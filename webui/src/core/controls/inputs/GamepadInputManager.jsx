// Gamepad Input Manager
// Purpose: Converts polled gamepad state into normalized control actions/commands. Scope: Integrates bindings, deadzone math, and dispatch callbacks for driving.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useControlActions, useControlSelector } from '../ControlContext.jsx';
import { dockTelemetryEqual, selectDockTelemetry } from '../../telemetry/telemetryViews.js';
import { useTelemetrySelector } from '../../telemetry/TelemetryContext.jsx';
import { useSettingsNamespace } from '../../settings/index.js';
import {
  GAMEPAD_SETTINGS_DEFAULTS,
  GAMEPAD_PROFILE_DEFAULT,
  VIDEO_SETTINGS_DEFAULTS,
} from '../../settings/namespaces.js';
import { computeGamepadOutputs } from './gamepadBindings.js';
import {
  createProfileForPad,
  getPadSignature,
  pickActivePad,
  resolveGamepadProfile,
} from './gamepadProfiles.js';
import { computeGamepadAuxMotors } from './gamepadAuxMotors.js';
import { createCameraStick } from './gamepadCameraStick.js';
import { hasMeaningfulControllerChange, isControllerNeutral } from './gamepadActivity.js';
import { ZERO_AUX, ZERO_VECTOR, areAuxEqual, areVectorsEqual } from './motionState.js';
import { subscribeGamepadHub } from './gamepadHub.js';
import { isTextEntryActive } from './inputFocusUtils.js';
import {
  isControllerControlLocked,
  markControllerDisconnected,
  markControllerInputActive,
} from './controllerRuntime.js';
import { useChatActions, useChatFocus } from '../../chat/chatContexts.js';
import { useSessionActions, useSessionSelector } from '../../session/SessionContext.jsx';
import { cycleRoomLights, cycleVideoFilter, stepSongNote, toggleDocking } from './inputActions.js';

const SOURCE = 'gamepad';
const DRIVE_RATE_MS = 100;
const AUX_RATE_MS = 100;

function vectorMagnitude(vector) {
  return Math.hypot(vector.x || 0, vector.y || 0);
}

function isAuxIdle(aux) {
  return !aux.main && !aux.side && !aux.vacuum;
}

export default function GamepadInputManager() {
  const {
    setDriveVector,
    setAuxMotors,
    setServoAngle,
    setCameraAxisIntent,
    undock,
    sendCommand,
    toggleHeadlight,
    toggleLaser,
    registerInputState,
    sendSong,
    setSongNote,
    startHorn,
    stopHorn,
    setMicPttActive,
  } = useControlActions();
  const cameraAngle = useControlSelector((control) => control.state.camera?.angle);
  const cameraConfig = useControlSelector((control) => control.state.camera?.config);
  const roverId = useControlSelector((control) => control.state.roverId);
  const dockTelemetry = useTelemetrySelector(roverId, selectDockTelemetry, dockTelemetryEqual);
  const { focusChat } = useChatActions();
  const { isChatFocused } = useChatFocus();
  const { homeAssistantSetState, pushAlert } = useSessionActions();
  const homeAssistant = useSessionSelector((state) => state.session?.homeAssistant || null);
  const role = useSessionSelector((state) => state.session?.role || null);
  const sessionMode = useSessionSelector((state) => state.session?.mode || null);
  const songNote = useControlSelector((control) => control.state.song?.note);
  const { value: videoSettings, save: saveVideoSettings } = useSettingsNamespace('video');
  const { value: gamepadSettings, save: saveGamepadSettings } = useSettingsNamespace('gamepad');
  const profileCacheRef = useRef(new Set());
  const lastVectorRef = useRef(ZERO_VECTOR);
  const lastAuxRef = useRef(ZERO_AUX);
  const reverseStateRef = useRef({ main: false, side: false });
  const buttonStateRef = useRef(new Map());
  const lastDriveSentAtRef = useRef(0);
  const lastAuxSentAtRef = useRef(0);
  const [cameraStick] = useState(createCameraStick);
  const previousPadRef = useRef(null);
  const lastConnectedSignatureRef = useRef(null);
  const lastConnectedInstanceKeyRef = useRef(null);
  const lastRegisteredSignatureRef = useRef(null);
  const controllerLockedRef = useRef(false);
  const waitingForNeutralRef = useRef(false);
  // The hub subscription is intentionally stable, so this ref is the bridge back to the latest
  // React values. Rewriting it after each commit is cheaper than tearing down browser gamepad
  // listeners every time settings, camera state, or control callbacks change.
  const latestRef = useRef(null);

  const ensureProfile = useCallback((padState) => {
    const latest = latestRef.current;
    if (!latest) return;
    const signature = padState.signature ?? getPadSignature(padState);
    if (latest.gamepadSettings?.profiles?.[signature] || profileCacheRef.current.has(signature)) {
      return;
    }
    profileCacheRef.current.add(signature);
    latest.saveGamepadSettings((prev) => {
      const current = prev ?? GAMEPAD_SETTINGS_DEFAULTS;
      if (current.profiles?.[signature]) return current;
      const base = resolveGamepadProfile(
        current?.defaults?.profile,
        GAMEPAD_PROFILE_DEFAULT,
      );
      const nextProfile = createProfileForPad(padState, base);
      return {
        ...current,
        profiles: {
          ...(current.profiles ?? {}),
          [signature]: nextProfile,
        },
      };
    });
  }, []);

  // Returns true on press, false on release, and null while nothing changed.
  const takeButtonChange = useCallback((actionId, value) => {
    const pressed = Boolean(value);
    const wasPressed = buttonStateRef.current.get(actionId) || false;
    buttonStateRef.current.set(actionId, pressed);
    return pressed === wasPressed ? null : pressed;
  }, []);

  const neutralizeController = useCallback((latest) => {
    /*
      Every path that makes controller commands unsafe converges here. In particular, held horn
      and microphone actions need releases just as much as drive and motor axes need zeroes.
    */
    latest.setCameraAxisIntent(0);
    if (!areVectorsEqual(lastVectorRef.current, ZERO_VECTOR)) {
      lastVectorRef.current = ZERO_VECTOR;
      latest.setDriveVector(ZERO_VECTOR, { source: SOURCE });
    }
    if (!areAuxEqual(lastAuxRef.current, ZERO_AUX)) {
      lastAuxRef.current = ZERO_AUX;
      latest.setAuxMotors(ZERO_AUX);
    }
    if (buttonStateRef.current.get('hornHonk')) latest.stopHorn();
    if (buttonStateRef.current.get('micPtt')) latest.setMicPttActive(false);
    buttonStateRef.current = new Map();
    reverseStateRef.current = { main: false, side: false };
  }, []);

  const activeInstanceKey = useMemo(
    () => gamepadSettings?.activeInstanceKey ?? null,
    [gamepadSettings?.activeInstanceKey],
  );

  useLayoutEffect(() => {
    // Layout timing matters because the requestAnimationFrame gamepad poll can run immediately
    // after React commits. Updating this ref before paint keeps the stable hub callback aligned
    // with the newest settings and control actions without resubscribing to the hub.
    latestRef.current = {
      activeInstanceKey,
      adminCanControlLockedLights:
        role === 'lockdown' || (role === 'admin' && sessionMode !== 'lockdown'),
      cameraAngle,
      cameraConfig,
      dockTelemetry,
      focusChat,
      gamepadSettings,
      homeAssistant,
      homeAssistantSetState,
      isChatFocused,
      pushAlert,
      registerInputState,
      roverId,
      undock,
      sendCommand,
      saveGamepadSettings,
      saveVideoSettings,
      sendSong,
      setAuxMotors,
      setCameraAxisIntent,
      setDriveVector,
      setMicPttActive,
      setSongNote,
      setServoAngle,
      songNote,
      startHorn,
      stopHorn,
      toggleHeadlight,
      toggleLaser,
      videoColorFilter: videoSettings?.colorFilter ?? VIDEO_SETTINGS_DEFAULTS.colorFilter,
    };
  });

  useEffect(() => {
    const unsubscribe = subscribeGamepadHub((hubState) => {
      const latest = latestRef.current;
      if (!latest) return;
      const activePad = pickActivePad(hubState.pads, latest.activeInstanceKey);
      if (!activePad) {
        // A disconnect cannot provide release samples, so synthesize every required release once.
        neutralizeController(latest);
        markControllerDisconnected(lastConnectedSignatureRef.current);
        previousPadRef.current = null;
        lastConnectedSignatureRef.current = null;
        lastConnectedInstanceKeyRef.current = null;
        lastRegisteredSignatureRef.current = null;
        controllerLockedRef.current = false;
        waitingForNeutralRef.current = false;
        lastDriveSentAtRef.current = 0;
        lastAuxSentAtRef.current = 0;
        latest.registerInputState(SOURCE, { connected: false });
        return;
      }

      if (
        lastConnectedInstanceKeyRef.current &&
        lastConnectedInstanceKeyRef.current !== activePad.instanceKey
      ) {
        /* Browser slots distinguish two identical controllers. Neutralize the old owner before
           accepting the replacement and require any controls already held on the new pad to be
           released, preventing a selection change from inheriting drive, horn, or microphone. */
        neutralizeController(latest);
        previousPadRef.current = null;
        lastRegisteredSignatureRef.current = null;
        waitingForNeutralRef.current = true;
      }

      if (hasMeaningfulControllerChange(activePad, previousPadRef.current)) {
        markControllerInputActive(activePad);
      }
      previousPadRef.current = activePad;
      lastConnectedSignatureRef.current = activePad.signature;
      lastConnectedInstanceKeyRef.current = activePad.instanceKey;

      const controlsBlocked = isTextEntryActive() || isControllerControlLocked();
      if (controlsBlocked) {
        /* Configuration and text entry still receive hub snapshots, but they must never leak
           through to physical rover actions. Only publish/reset on the transition into the lock. */
        if (!controllerLockedRef.current) {
          neutralizeController(latest);
          latest.registerInputState(SOURCE, { connected: true, blocked: true });
        }
        controllerLockedRef.current = true;
        waitingForNeutralRef.current = true;
        return;
      }
      if (controllerLockedRef.current) {
        controllerLockedRef.current = false;
        latest.registerInputState(SOURCE, { connected: true, blocked: false });
      }
      /* A control held while a dialog closes must not become a fresh command. Require a neutral
         sample before rearming the controller, just like releasing an emergency-stop switch. */
      if (waitingForNeutralRef.current) {
        if (!isControllerNeutral(activePad)) return;
        waitingForNeutralRef.current = false;
      }

      ensureProfile(activePad);
      const signature = activePad.signature;
      const storedProfile =
        latest.gamepadSettings?.profiles?.[signature] ??
        latest.gamepadSettings?.defaults?.profile ??
        GAMEPAD_PROFILE_DEFAULT;
      const profile = resolveGamepadProfile(storedProfile, GAMEPAD_PROFILE_DEFAULT);
      const outputs = computeGamepadOutputs(activePad, profile);

      const driveVector = {
        ...outputs.driveVector,
        boost: Boolean(outputs.buttons.boostModifier),
      };
      if (!areVectorsEqual(driveVector, lastVectorRef.current)) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        const idle = vectorMagnitude(driveVector) < 0.02;
        if (idle || now - lastDriveSentAtRef.current >= DRIVE_RATE_MS) {
          lastVectorRef.current = driveVector;
          lastDriveSentAtRef.current = now;
          const precisionSpeed = profile.calibration?.precisionSpeed ?? 100;
          const baseSpeed = profile.calibration?.baseSpeed ?? 500;
          const turboSpeed = profile.calibration?.turboSpeed ?? 500;
          latest.setDriveVector(driveVector, {
            source: SOURCE,
            speedOptions: outputs.buttons.slowModifier
              ? { baseSpeed: precisionSpeed, boostSpeed: precisionSpeed }
              : { baseSpeed, boostSpeed: turboSpeed },
          });
        }
      }

      const aux = computeGamepadAuxMotors(outputs, reverseStateRef.current, profile.calibration);
      if (!areAuxEqual(aux, lastAuxRef.current)) {
        const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
        if (isAuxIdle(aux) || now - lastAuxSentAtRef.current >= AUX_RATE_MS) {
          lastAuxRef.current = aux;
          lastAuxSentAtRef.current = now;
          latest.setAuxMotors(aux);
        }
      }

      const pressActions = {
        mainReverse: () => { reverseStateRef.current.main = !reverseStateRef.current.main; },
        sideReverse: () => { reverseStateRef.current.side = !reverseStateRef.current.side; },
        driveMacro: latest.undock,
        dockMacro: () => toggleDocking(latest),
        headlightToggle: latest.toggleHeadlight,
        laserToggle: latest.toggleLaser,
        videoFilterCycle: () => cycleVideoFilter(latest),
        chatFocus: () => { if (!latest.isChatFocused) latest.focusChat(); },
        songNoteUp: () => stepSongNote(latest, 1),
        songNoteDown: () => stepSongNote(latest, -1),
        homeAssistantOn: () => cycleRoomLights(latest, 'on'),
        homeAssistantOff: () => cycleRoomLights(latest, 'off'),
      };
      for (const [actionId, onPress] of Object.entries(pressActions)) {
        if (takeButtonChange(actionId, outputs.buttons[actionId]) === true) onPress();
      }

      // Horn and microphone run for as long as they are held.
      const hornChange = takeButtonChange('hornHonk', outputs.buttons.hornHonk);
      if (hornChange !== null) (hornChange ? latest.startHorn : latest.stopHorn)();
      const micChange = takeButtonChange('micPtt', outputs.buttons.micPtt);
      if (micChange !== null) latest.setMicPttActive(micChange);

      /*
        PTZ zoom consumes the live signed gamepad axis, including its zero
        position, so releasing the stick is an explicit stop instead of merely
        ending calls to the old servo updater. Rover camera servos return false
        here and continue through their established absolute/velocity mapping.
      */
      const handledAsPtzZoom = latest.setCameraAxisIntent(outputs.cameraAxis);
      /* Tank mode's camera input is a pair of direction buttons rather than a position-bearing
         analog axis. Always interpret those buttons as velocity commands; absolute mode would
         incorrectly jump directly to a servo endpoint on every D-pad press. The saved analog
         camera preference remains untouched and resumes when single-stick steering is selected. */
      const cameraCalibration = profile.calibration?.driveMode === 'tank'
        ? { ...profile.calibration, cameraMode: 'velocity' }
        : profile.calibration;
      if (
        !handledAsPtzZoom &&
        (cameraCalibration?.cameraMode === 'velocity' || Math.abs(outputs.cameraAxis) > 0.001)
      ) {
        cameraStick({
          axisValue: outputs.cameraAxis,
          calibration: cameraCalibration,
          config: latest.cameraConfig,
          currentAngle: latest.cameraAngle,
          setAngle: latest.setServoAngle,
        });
      }

      /* Raw values remain in the dedicated hub used by diagnostics. The shared reducer only
         needs connection identity, which avoids forcing the entire provider through 60 updates/s. */
      if (lastRegisteredSignatureRef.current !== signature) {
        lastRegisteredSignatureRef.current = signature;
        latest.registerInputState(SOURCE, {
          connected: true,
          blocked: false,
          signature,
          id: activePad.id,
          index: activePad.index,
        });
      }
    });
    return () => {
      unsubscribe();
      const latest = latestRef.current;
      if (latest) neutralizeController(latest);
      markControllerDisconnected(lastConnectedSignatureRef.current);
    };
  }, [ensureProfile, takeButtonChange, cameraStick, neutralizeController]);

  return null;
}
