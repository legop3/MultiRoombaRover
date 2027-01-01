// Keyboard Input Manager
// Purpose: Captures and translates keyboard events into normalized control intents. Scope: Owns keydown/keyup listeners and dispatch coordination for drive controls.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useControlActions, useControlSelector } from '../ControlContext.jsx';
import { dockTelemetryEqual, selectDockTelemetry } from '../../telemetry/telemetryViews.js';
import { useTelemetrySelector } from '../../telemetry/TelemetryContext.jsx';
import { useChatActions, useChatFocus } from '../../chat/chatContexts.js';
import { useSessionActions, useSessionSelector } from '../../session/SessionContext.jsx';
import { normalizeKeymapEntries, tokensForEvent } from '../keymapUtils.js';
import { isKeyboardCaptureLocked } from './keyboardCaptureLock.js';
import { markKeyboardInputActive } from './controllerRuntime.js';
import { isTextInputElement } from './inputFocusUtils.js';
import { useSettingsNamespace } from '../../settings/index.js';
import { SONG_REPEAT_MS } from '../constants.js';
import {
  bindingActive,
  computeKeyboardAuxMotors,
  computeKeyboardDriveVector,
  getKeyboardDriveSpeedOptions,
  isPrecisionDriveActive,
  resolveKeyboardSpeeds,
} from './driveIntent.js';
import { mapTiltSpeedToInterval, resolveTiltSpeed } from './tiltSpeed.js';
import { cycleRoomLights, cycleVideoFilter, stepSongNote, toggleDocking } from './inputActions.js';
import { normalizeVideoFilter } from '../../../lib/videoFilters.js';
import { createHoldRepeater } from './holdRepeater.js';
import { ZERO_AUX, ZERO_VECTOR, areAuxEqual, areVectorsEqual } from './motionState.js';

const SOURCE = 'keyboard';
const PRECISION_SERVO_NUDGE_DEGREES = 0.25;

function shouldIgnoreEvent(event) {
  return isTextInputElement(event?.target);
}

export default function KeyboardInputManager() {
  const {
    setDriveVector,
    setAuxMotors,
    nudgeServo,
    setCameraAxisIntent,
    undock,
    sendCommand,
    stopAllMotion,
    registerInputState,
    setCameraPrecisionMode,
    toggleHeadlight,
    toggleLaser,
    startHorn,
    stopHorn,
    setMicPttActive,
    setSongNote,
    sendSong,
  } = useControlActions();
  const rawKeymap = useControlSelector((control) => control.state.keymap);
  const cameraNudgeDegrees = useControlSelector((control) => control.state.camera?.config?.nudgeDegrees);
  const songNote = useControlSelector((control) => control.state.song?.note);
  const roverId = useControlSelector((control) => control.state.roverId);
  const dockTelemetry = useTelemetrySelector(roverId, selectDockTelemetry, dockTelemetryEqual);
  const hornActive = useControlSelector((control) => Boolean(control.state.horn?.active));
  const homeAssistant = useSessionSelector((state) => state.session?.homeAssistant || null);
  const role = useSessionSelector((state) => state.session?.role || null);
  const mode = useSessionSelector((state) => state.session?.mode || null);
  const adminCanControlLockedLights = role === 'lockdown' || (role === 'admin' && mode !== 'lockdown');
  const { homeAssistantSetState, pushAlert } = useSessionActions();
  const { focusChat } = useChatActions();
  const { isChatFocused } = useChatFocus();
  const { value: inputSettings } = useSettingsNamespace('inputs');
  const { value: videoSettings, save: saveVideoSettings } = useSettingsNamespace('video');
  const videoColorFilter = normalizeVideoFilter(videoSettings?.colorFilter);
  const keymap = useMemo(() => normalizeKeymapEntries(rawKeymap), [rawKeymap]);
  const actionTokens = useMemo(() => {
    const tokens = new Set();
    Object.values(keymap).forEach((bindingSet) => {
      if (!bindingSet) return;
      bindingSet.forEach((token) => tokens.add(token));
    });
    return tokens;
  }, [keymap]);
  const keyboardSpeeds = useMemo(() => {
    return resolveKeyboardSpeeds(inputSettings);
  }, [inputSettings]);
  const servoRepeatMs = mapTiltSpeedToInterval(resolveTiltSpeed(inputSettings?.keyboard));
  const servoStep = useMemo(
    () => Math.abs(cameraNudgeDegrees || 1),
    [cameraNudgeDegrees],
  );

  const activeTokensRef = useRef(new Set());
  const lastVectorRef = useRef(ZERO_VECTOR);
  const lastAuxRef = useRef(ZERO_AUX);
  const hornActiveRef = useRef(false);
  // Global keyboard listeners must stay mounted while React state churns underneath them. This
  // ref is rewritten after every commit so the stable handlers can still use fresh settings,
  // keymaps, and action callbacks without making listener registration depend on those values.
  const latestRef = useRef(null);

  const driveFromKeys = useCallback(() => {
    const latest = latestRef.current;
    if (!latest) return;
    const tokensSnapshot = new Set(activeTokensRef.current);
    const precisionActive = isPrecisionDriveActive(tokensSnapshot, latest.keymap);
    const speedOptions = getKeyboardDriveSpeedOptions(tokensSnapshot, latest.keymap, latest.keyboardSpeeds);
    const vector = computeKeyboardDriveVector(tokensSnapshot, latest.keymap);
    const aux = computeKeyboardAuxMotors(tokensSnapshot, latest.keymap);
    /*
      Keyboard precision is a held modifier, so publish the camera precision
      state from the same token snapshot that drives movement. This keeps the
      servo UI in lockstep with the actual precision-driving intent.
    */
    latest.setCameraPrecisionMode(precisionActive);
    if (!areVectorsEqual(vector, lastVectorRef.current)) {
      lastVectorRef.current = vector;
      latest.setDriveVector(vector, { source: SOURCE, speedOptions });
    }
    if (!areAuxEqual(aux, lastAuxRef.current)) {
      lastAuxRef.current = aux;
      latest.setAuxMotors(aux);
    }
    latest.registerInputState(SOURCE, {
      keys: Array.from(tokensSnapshot),
      vector,
      aux,
    });
  }, []);

  // Signed direction of a pair of opposing keys; pressing both cancels out.
  const heldDirection = useCallback((upAction, downAction) => {
    const latest = latestRef.current;
    if (!latest) return 0;
    const up = bindingActive(latest.keymap[upAction], activeTokensRef.current);
    const down = bindingActive(latest.keymap[downAction], activeTokensRef.current);
    return (up ? 1 : 0) - (down ? 1 : 0);
  }, []);

  const cameraRepeater = useMemo(() => createHoldRepeater(() => {
    const direction = heldDirection('cameraUp', 'cameraDown');
    if (direction === 0) return null;
    const latest = latestRef.current;
    const precisionActive = isPrecisionDriveActive(activeTokensRef.current, latest.keymap);
    const step = precisionActive ? PRECISION_SERVO_NUDGE_DEGREES : latest.servoStep;
    if (!latest.setCameraAxisIntent(direction)) latest.nudgeServo(direction * step);
    return latest.servoRepeatMs;
  }), [heldDirection]);

  const songRepeater = useMemo(() => createHoldRepeater(() => {
    const direction = heldDirection('songNoteUp', 'songNoteDown');
    if (direction === 0) return null;
    stepSongNote(latestRef.current, direction);
    return SONG_REPEAT_MS;
  }), [heldDirection]);

  const updateRepeaters = useCallback(() => {
    if (heldDirection('cameraUp', 'cameraDown') === 0) {
      /*
        Keyup must publish a real neutral PTZ zoom intent before the repeat loop
        disappears. Rover servos ignore this generic axis release and retain
        their existing nudge behavior because setCameraAxisIntent returns false
        whenever PTZ is not the active target.
      */
      latestRef.current?.setCameraAxisIntent(0);
      cameraRepeater.stop();
    } else {
      cameraRepeater.start();
    }
    if (heldDirection('songNoteUp', 'songNoteDown') === 0) songRepeater.stop();
    else songRepeater.start();
  }, [cameraRepeater, heldDirection, songRepeater]);

  const resetAll = useCallback(() => {
    const latest = latestRef.current;
    activeTokensRef.current.clear();
    lastVectorRef.current = ZERO_VECTOR;
    lastAuxRef.current = ZERO_AUX;
    cameraRepeater.stop();
    songRepeater.stop();
    if (hornActiveRef.current) {
      hornActiveRef.current = false;
      latest?.stopHorn();
    }
    latest?.setMicPttActive(false);
    latest?.setCameraPrecisionMode(false);
    latest?.stopAllMotion();
    latest?.registerInputState(SOURCE, { keys: [], vector: ZERO_VECTOR, aux: ZERO_AUX });
  }, [cameraRepeater, songRepeater]);

  useLayoutEffect(() => {
    // The assignment lives in a layout effect instead of render because the current React lint
    // rules reserve refs for effects and event handlers. Layout timing keeps the ref current
    // before the browser can deliver the next keyboard event after a committed render.
    latestRef.current = {
      actionTokens,
      dockTelemetry,
      focusChat,
      homeAssistant,
      homeAssistantSetState,
      isChatFocused,
      adminCanControlLockedLights,
      keyboardSpeeds,
      keymap,
      nudgeServo,
      pushAlert,
      registerInputState,
      roverId,
      undock,
      sendCommand,
      saveVideoSettings,
      sendSong,
      servoRepeatMs,
      servoStep,
      setAuxMotors,
      setCameraAxisIntent,
      setCameraPrecisionMode,
      setDriveVector,
      setMicPttActive,
      setSongNote,
      songNote,
      startHorn,
      stopAllMotion,
      stopHorn,
      toggleHeadlight,
      toggleLaser,
      videoColorFilter,
    };
  });

  useEffect(() => {
    function handleKeyDown(event) {
      const latest = latestRef.current;
      if (!latest) return;
      if (isKeyboardCaptureLocked()) return;
      if (shouldIgnoreEvent(event)) return;
      const tokens = tokensForEvent(event);
      if (tokens.length === 0) return;
      const tokenSet = new Set(tokens);
      /*
        Shortcut prompts follow the last meaningful control device, not arbitrary typing. Only a
        key that participates in the configured control map claims keyboard modality.
      */
      if (tokens.some((token) => latest.actionTokens.has(token))) {
        markKeyboardInputActive();
      }
      if (bindingActive(latest.keymap.chatFocus, tokenSet)) {
        event.preventDefault();
        resetAll();
        if (!latest.isChatFocused) {
          latest.focusChat();
        }
        return;
      }
      if (tokens.some((token) => latest.actionTokens.has(token))) {
        event.preventDefault();
      }
      const newlyPressed = tokens.filter((token) => !activeTokensRef.current.has(token));
      newlyPressed.forEach((token) => activeTokensRef.current.add(token));

      // A key bound to several actions only runs the first one in this order.
      const pressActions = {
        driveMacro: latest.undock,
        dockMacro: () => toggleDocking(latest),
        headlightToggle: latest.toggleHeadlight,
        laserToggle: latest.toggleLaser,
        videoFilterCycle: () => cycleVideoFilter(latest),
        hornHonk: () => { if (!hornActiveRef.current) hornActiveRef.current = Boolean(latest.startHorn()); },
        micPtt: () => latest.setMicPttActive(true),
        homeAssistantOn: () => cycleRoomLights(latest, 'on'),
        homeAssistantOff: () => cycleRoomLights(latest, 'off'),
      };
      const pressedAction = Object.keys(pressActions).find((actionId) =>
        newlyPressed.some((token) => latest.keymap[actionId]?.has(token)));
      if (pressedAction) pressActions[pressedAction]();

      updateRepeaters();
      driveFromKeys();
    }

    function handleKeyUp(event) {
      const latest = latestRef.current;
      if (!latest) return;
      if (isKeyboardCaptureLocked()) return;
      const tokens = tokensForEvent(event);
      tokens.forEach((token) => activeTokensRef.current.delete(token));
      if (hornActiveRef.current && !bindingActive(latest.keymap.hornHonk, activeTokensRef.current)) {
        hornActiveRef.current = false;
        latest.stopHorn();
      }
      if (!bindingActive(latest.keymap.micPtt, activeTokensRef.current)) {
        latest.setMicPttActive(false);
      }
      updateRepeaters();
      driveFromKeys();
    }

    function handleBlur() {
      resetAll();
    }

    // The global listeners are intentionally registered through stable handlers. High-frequency
    // control context updates should refresh latestRef.current, not force the browser to detach
    // and reattach window listeners while someone may be driving.
    window.addEventListener('keydown', handleKeyDown, { capture: true });
    window.addEventListener('keyup', handleKeyUp, { capture: true });
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('keyup', handleKeyUp, { capture: true });
      window.removeEventListener('blur', handleBlur);
    };
  }, [driveFromKeys, resetAll, updateRepeaters]);

  const latestResetAllRef = useRef(resetAll);
  useEffect(() => {
    latestResetAllRef.current = resetAll;
  }, [resetAll]);

  useEffect(() => {
    latestResetAllRef.current();
  }, [roverId]);

  useEffect(() => {
    hornActiveRef.current = hornActive;
  }, [hornActive]);

  useEffect(
    () => () => {
      cameraRepeater.stop();
      songRepeater.stop();
    },
    [cameraRepeater, songRepeater],
  );

  return null;
}
