// Control Context Provider
// Purpose: Exposes control-system state/actions to control-capable components. Scope: Owns reducer wiring, pipeline integration, and top-level provider hooks.
/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { controlReducer, initialControlState } from './controlReducer.js';
import { computeDifferentialSpeeds } from './controlMath.js';
import { useCommandPipeline } from './commandPipeline.js';
import { SONG_DEFAULT_NOTE } from './constants.js';
import { useSettingsNamespace } from '../settings/index.js';
import { useSessionSelector } from '../session/SessionContext.jsx';
import { createSelectorStore, useStoreSelector } from '../selectorStore.js';
import { useOvercurrentLimiter } from './overcurrentLimiter.js';
import { usePtzControlAdapter } from './ptzControlAdapter.js';
import useAutomaticRoomLights from './useAutomaticRoomLights.js';
import useHorn from './useHorn.js';
import useKeymapSettings from './useKeymapSettings.js';
import useServoCamera from './useServoCamera.js';
import { trackAnalyticsEvent } from '../analytics/index.js';

const ControlSystemContext = createContext(null);

/*
  Public action functions keep stable identities. Each wrapper reads the current
  implementation at call time, so consumers can depend on actions without
  re-rendering just because the implementation now closes over a new state slice,
  pipeline object, or settings value.
*/
function useStableActions(implementations) {
  const implementationsRef = useRef(implementations);
  useLayoutEffect(() => {
    implementationsRef.current = implementations;
  });
  const [stableActions] = useState(() =>
    Object.fromEntries(
      Object.keys(implementations).map((name) => [
        name,
        (...args) => implementationsRef.current[name](...args),
      ]),
    ),
  );
  return stableActions;
}

export function ControlSystemProvider({ children }) {
  const [state, dispatch] = useReducer(controlReducer, initialControlState);
  const { value: pageSettings } = useSettingsNamespace('page');
  const roverId = useSessionSelector((state) => state.session?.assignment?.roverId ?? null);
  const overcurrentLimiter = useOvercurrentLimiter(roverId);
  /*
    Motor commands now remain raw until they reach the server-owned protection
    service. Applying another transform here would make non-admin commands pass
    through two independent limiters and would let browser lifecycle determine
    whether protection exists at all.
  */
  const pipeline = useCommandPipeline();
  const ptzControls = usePtzControlAdapter();

  const recordControlIntent = useCallback(() => {
    dispatch({ type: 'control/record-intent' });
  }, []);

  useEffect(() => {
    dispatch({ type: 'control/set-rover', payload: pipeline.roverId });
  }, [pipeline.roverId]);

  const { enableSensorStream } = pipeline;
  useEffect(() => {
    if (roverId) enableSensorStream();
  }, [roverId, enableSensorStream]);

  const { turnOnRoomLights, lockedOn: roomLightsLockedOn } = useAutomaticRoomLights(state.mode);
  const { updateKeyBinding, resetKeyBindings } = useKeymapSettings(state.keymap, dispatch);
  const servoCamera = useServoCamera({
    angle: state.camera.angle,
    dispatch,
    pipeline,
    ptzControls,
    recordControlIntent,
    roverId,
  });
  const { startHorn, stopHorn } = useHorn({ dispatch, horn: state.horn, pipeline, recordControlIntent });

  const setMode = useCallback(
    (mode) => {
      dispatch({ type: 'control/set-mode', payload: mode });
    },
    [],
  );

  const driveEngagementRoverRef = useRef(null);

  useEffect(() => {
    /* A new assignment gets one meaningful movement conversion event. */
    driveEngagementRoverRef.current = null;
  }, [pipeline.roverId]);

  const setDriveVector = useCallback(
    (vector, meta = {}) => {
      const speedOptions = { ...(meta.speedOptions || {}) };
      const computed = computeDifferentialSpeeds(vector, speedOptions);
      const isMoving = computed.speeds.left !== 0 || computed.speeds.right !== 0;
      if (pipeline.roverId && isMoving && driveEngagementRoverRef.current !== pipeline.roverId) {
        driveEngagementRoverRef.current = pipeline.roverId;
        trackAnalyticsEvent('drive_engaged', {
          roverId: pipeline.roverId,
          source: meta.source || 'unknown',
        });
      }
      dispatch({
        type: 'control/update-drive',
        payload: { ...computed, source: meta.source ?? null },
      });
      recordControlIntent();
      if (ptzControls.applyDriveVector(vector, meta)) return;
      pipeline.sendDriveDirect(computed.speeds);
    },
    [pipeline, ptzControls, recordControlIntent],
  );

  const setAuxMotors = useCallback(
    (values = {}) => {
      const payload = pipeline.sendAuxMotors(values) ?? values;
      dispatch({
        type: 'control/set-aux-motors',
        payload,
      });
      recordControlIntent();
    },
    [pipeline, recordControlIntent],
  );

  const sendCommand = useCallback((type, data = {}) => {
    recordControlIntent();
    pipeline.emitCommand({ type, data }, (result) => {
      if (result?.error) alert(result.error);
    });
  }, [pipeline, recordControlIntent]);

  const undock = useCallback(() => {
    setMode('drive');
    turnOnRoomLights();
    sendCommand('undock', { speed: pageSettings.undockSpeed ?? undefined });
  }, [pageSettings.undockSpeed, sendCommand, setMode, turnOnRoomLights]);

  const stopAllMotion = useCallback(() => {
    dispatch({
      type: 'control/update-drive',
      payload: {
        vector: { x: 0, y: 0, boost: false },
        speeds: { left: 0, right: 0 },
        source: 'system-stop',
      },
    });
    if (ptzControls.isActive) {
      ptzControls.stopMotion();
      return;
    }
    pipeline.sendDriveDirect({ left: 0, right: 0 });
    pipeline.sendAuxMotors({ main: 0, side: 0, vacuum: 0 });
  }, [pipeline, ptzControls]);

  const sendOiCommand = useCallback(
    (command) => {
      pipeline.sendOiCommand(command);
    },
    [pipeline],
  );

  const setSensorStream = useCallback(
    (enable) => {
      if (!pipeline.roverId) return;
      pipeline.emitCommand({
        type: 'sensorStream',
        data: { sensorStream: { enable } },
      });
    },
    [pipeline],
  );

  const setHeadlight = useCallback(
    (headlightOn) => {
      if (ptzControls.setSpotlight(headlightOn)) {
        recordControlIntent();
        return;
      }
      if (!pipeline.headlight) return;
      // Web controls now speak in logical device state. Any electrical
      // inversion needed by the actual GPIO driver is handled by roverd's
      // activeLow config, so this command stays readable and direct.
      const action = typeof headlightOn === 'boolean' ? (headlightOn ? 'on' : 'off') : 'toggle';
      pipeline.sendHeadlight(action);
      recordControlIntent();
    },
    [pipeline, ptzControls, recordControlIntent],
  );

  const toggleHeadlight = useCallback(() => {
    setHeadlight();
  }, [setHeadlight]);

  const setLaser = useCallback(
    (laserOn) => {
      if (ptzControls.setIr(laserOn)) {
        recordControlIntent();
        return;
      }
      if (!pipeline.laser) return;
      if (roomLightsLockedOn && laserOn !== false) return;
      // The laser shares the same logical toggle contract as the headlight; it
      // is separate only because it has its own GPIO pin, UI control, and keybind.
      const action = typeof laserOn === 'boolean' ? (laserOn ? 'on' : 'off') : 'toggle';
      pipeline.sendLaser(action);
      recordControlIntent();
    },
    [pipeline, ptzControls, recordControlIntent, roomLightsLockedOn],
  );

  const toggleLaser = useCallback(() => {
    setLaser();
  }, [setLaser]);

  const setSongNote = useCallback(
    (note) => {
      const next = typeof note === 'number' ? note : SONG_DEFAULT_NOTE;
      dispatch({ type: 'control/set-song-note', payload: next });
      return next;
    },
    [],
  );

  const sendSong = useCallback(
    (notes, options) => {
      return pipeline.sendSong(notes, options);
    },
    [pipeline],
  );

  const registerInputState = useCallback((source, data) => {
    dispatch({ type: 'control/register-input-state', payload: { source, state: data } });
  }, []);

  const setMicPttActive = useCallback((active, touchRoverId) => {
    dispatch({ type: 'control/set-mic-ptt', payload: { active: Boolean(active), touchRoverId } });
  }, []);

  const setPeripheralControl = useCallback(
    (peripheralId, controlId, value) => {
      const sent = pipeline.sendPeripheralControl(peripheralId, controlId, value);
      if (sent) {
        // The generic protocol is currently command-only. Recording the value
        // here lets every renderer instance share the browser's latest intent
        // without pretending that it is device-reported telemetry.
        dispatch({
          type: 'control/set-peripheral-value',
          payload: {
            roverId: pipeline.roverId,
            peripheralId,
            controlId,
            value,
          },
        });
        recordControlIntent();
      }
      return sent;
    },
    [pipeline, recordControlIntent],
  );

  const actions = useStableActions({
    setMode,
    setDriveVector,
    setAuxMotors,
    ...servoCamera,
    undock,
    sendCommand,
    stopAllMotion,
    sendOiCommand,
    setSensorStream,
    setHeadlight,
    toggleHeadlight,
    setLaser,
    toggleLaser,
    updateKeyBinding,
    resetKeyBindings,
    registerInputState,
    setSongNote,
    sendSong,
    startHorn,
    stopHorn,
    setPeripheralControl,
    setMicPttActive,
  });

  const snapshot = useMemo(
    () => ({ state, dispatch, pipeline, ptzControls, overcurrentLimiter, actions }),
    [state, pipeline, ptzControls, overcurrentLimiter, actions],
  );

  // Seeded with the first snapshot because descendants select from the store
  // during that same render pass. Later snapshots are published after commit.
  const [store] = useState(() => createSelectorStore(snapshot));
  useLayoutEffect(() => {
    store.setState(() => snapshot);
  }, [snapshot, store]);

  const value = useMemo(() => ({ store, actions }), [actions, store]);

  return <ControlSystemContext.Provider value={value}>{children}</ControlSystemContext.Provider>;
}

function useControlContext() {
  const context = useContext(ControlSystemContext);
  if (!context) {
    throw new Error('Control hooks must be used within ControlSystemProvider');
  }
  return context;
}

export function useControlSelector(selector, equalityFn) {
  return useStoreSelector(useControlContext().store, selector, equalityFn);
}

export function useControlActions() {
  return useControlContext().actions;
}
