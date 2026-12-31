// Gamepad Profile Settings Hook
// Purpose: Owns the selected controller, its saved profile, and capturing new bindings from live input.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSettingsNamespace } from '../../../core/settings/index.js';
import { GAMEPAD_PROFILE_DEFAULT } from '../../../core/settings/namespaces.js';
import {
  createProfileForPad,
  pickActivePad,
  resolveGamepadProfile,
} from '../../../core/controls/inputs/gamepadBindings.js';
import { useGamepadHubState } from '../../../core/controls/inputs/gamepadHub.js';
import { acquireControllerControlLock } from '../../../core/controls/inputs/controllerRuntime.js';
import { ACTIONS } from './constants.js';
import { buildDescriptorFromCapture, snapshotBaseline, sourcesUseSamePhysicalInput } from './helpers.js';

// How long a single button press waits for a second button before it is saved.
const CHORD_WINDOW_MS = 220;

function actionDriveMode(actionId) {
  return ACTIONS.find((action) => action.id === actionId)?.driveMode ?? null;
}

function readStoredProfile(settings, signature) {
  const stored = (signature && settings.profiles?.[signature]) ?? settings.defaults?.profile;
  return resolveGamepadProfile(stored ?? GAMEPAD_PROFILE_DEFAULT, GAMEPAD_PROFILE_DEFAULT);
}

function assignSource(profile, action, descriptor) {
  const bindingsWithoutConflict = Object.fromEntries(
    Object.entries(profile.bindings ?? {}).map(([actionId, binding]) => {
      if (actionId === action.id) return [actionId, binding];
      const otherMode = actionDriveMode(actionId);
      const captureMode = actionDriveMode(action.id);
      /* Opposing mode-only actions may intentionally reuse a physical input because runtime
         never activates them together. Common actions still conflict with both modes. */
      if (captureMode && otherMode && captureMode !== otherMode) return [actionId, binding];
      const sources = (binding?.sources ?? []).filter(
        (source) => !sourcesUseSamePhysicalInput(source, descriptor),
      );
      return [actionId, { ...binding, sources }];
    }),
  );
  return {
    ...profile,
    bindings: {
      /* A physical input has one owner by default. Removing an exact duplicate avoids two
         toggles firing from one press while still allowing deliberate multi-button chords. */
      ...bindingsWithoutConflict,
      [action.id]: { ...profile.bindings?.[action.id], kind: action.kind, sources: [descriptor] },
    },
  };
}

export default function useGamepadProfileSettings() {
  const hub = useGamepadHubState();
  const { value: settings, save } = useSettingsNamespace('gamepad');
  const [captureAction, setCaptureAction] = useState(null);
  const baselineRef = useRef(null);
  const captureCandidateRef = useRef(null);

  useEffect(() => {
    /* The settings panel remains a live control surface so operators can tune calibration while
       driving and immediately feel the result. Only capture owns the controller lock: without
       that narrow guard, pressing the input being assigned could also drive a wheel, start a
       motor, or toggle rover hardware before the new binding is saved. */
    if (!captureAction) return undefined;
    return acquireControllerControlLock('controller-binding-capture');
  }, [captureAction]);

  const activePad = useMemo(
    () => pickActivePad(hub.pads, settings.activeInstanceKey),
    [hub.pads, settings.activeInstanceKey],
  );
  const signature = activePad?.signature ?? null;
  const profile = useMemo(() => readStoredProfile(settings, signature), [settings, signature]);
  const driveMode = profile.calibration?.driveMode === 'tank' ? 'tank' : 'single';

  // Without a connected controller, edits go to the profile new controllers start from.
  const saveProfile = useCallback(
    (update) => {
      save((current) => {
        const next = update(readStoredProfile(current, signature));
        return signature
          ? { ...current, profiles: { ...current.profiles, [signature]: next } }
          : { ...current, defaults: { ...current.defaults, profile: next } };
      });
    },
    [save, signature],
  );

  useEffect(() => {
    if (!activePad || !signature || settings.profiles?.[signature]) return;
    saveProfile((base) => createProfileForPad(activePad, base));
  }, [activePad, saveProfile, settings.profiles, signature]);

  useEffect(() => {
    baselineRef.current = null;
    captureCandidateRef.current = null;
  }, [captureAction, signature]);

  useEffect(() => {
    if (!captureAction || !activePad) return;
    if (!baselineRef.current) {
      baselineRef.current = snapshotBaseline(activePad);
      return;
    }
    let descriptor = buildDescriptorFromCapture(activePad, baselineRef.current, captureAction);
    if (captureAction.kind === 'button' && descriptor?.kind !== 'chord') {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (descriptor && !captureCandidateRef.current) {
        /* Give the user a short window to add a modifier after the first button. Immediate capture
           makes chords physically impossible because browser frames never report both presses at
           precisely the same instant. */
        captureCandidateRef.current = { descriptor, startedAt: now };
        return;
      }
      if (!captureCandidateRef.current) return;
      if (now - captureCandidateRef.current.startedAt < CHORD_WINDOW_MS) return;
      /* A quick tap may already be released when the chord window expires. Preserve the original
         candidate so capture completes normally instead of waiting for an unrelated later press. */
      descriptor = captureCandidateRef.current.descriptor;
    }
    if (!descriptor) return;
    saveProfile((current) => assignSource(current, captureAction, descriptor));
    /* Hub snapshots drive this effect, but capture state is React-owned UI state. Deferring its
       reset to a microtask avoids a synchronous state cascade inside the effect while the id
       guard prevents an older completion from cancelling a newer capture request. */
    const completedActionId = captureAction.id;
    queueMicrotask(() => {
      setCaptureAction((current) => current?.id === completedActionId ? null : current);
    });
  }, [activePad, captureAction, saveProfile]);

  const setActiveInstanceKey = useCallback(
    (instanceKey) => save({ activeInstanceKey: instanceKey || null }),
    [save],
  );

  const updateProfile = useCallback(
    (patch) => saveProfile((current) => ({ ...current, ...patch })),
    [saveProfile],
  );

  const updateCalibration = useCallback(
    (patch) =>
      saveProfile((current) => ({ ...current, calibration: { ...current.calibration, ...patch } })),
    [saveProfile],
  );

  const setDriveMode = useCallback(
    (nextMode) => {
      updateCalibration({ driveMode: nextMode });
      setCaptureAction(null);
    },
    [updateCalibration],
  );

  const resetActiveProfile = useCallback(() => {
    /* Resetting only the selected hardware avoids erasing carefully tuned profiles for other
       controllers. Device metadata is rebuilt so the profile remains recognizable offline. */
    updateProfile(createProfileForPad(activePad, GAMEPAD_PROFILE_DEFAULT));
    setCaptureAction(null);
  }, [activePad, updateProfile]);

  const updateSources = useCallback(
    (actionId, update) =>
      saveProfile((current) => {
        const binding = current.bindings?.[actionId] ?? {};
        return {
          ...current,
          bindings: {
            ...current.bindings,
            [actionId]: { ...binding, sources: update(binding.sources ?? []) },
          },
        };
      }),
    [saveProfile],
  );

  const clearBinding = useCallback((action) => updateSources(action.id, () => []), [updateSources]);

  const invertBinding = useCallback(
    (action, axisKey = 'invert') =>
      updateSources(action.id, ([first, ...rest]) =>
        first ? [{ ...first, [axisKey]: !first[axisKey] }, ...rest] : [],
      ),
    [updateSources],
  );

  return {
    activePad,
    captureAction,
    clearBinding,
    driveMode,
    hub,
    invertBinding,
    profile,
    resetActiveProfile,
    setActiveInstanceKey,
    setCaptureAction,
    setDriveMode,
    updateCalibration,
    updateProfile,
  };
}
