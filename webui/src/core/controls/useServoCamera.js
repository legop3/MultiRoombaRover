// Servo Camera Hook
// Purpose: Owns the rover camera tilt angle and routes camera-axis input to the PTZ camera when one is being driven.
import { useCallback, useEffect, useRef } from 'react';
import { useTelemetrySelector } from '../telemetry/TelemetryContext.jsx';
import { dockTelemetryEqual, selectDockTelemetry } from '../telemetry/telemetryViews.js';
import { clamp } from './controlMath.js';
import { initialControlState } from './controlReducer.js';

function servoRange(config) {
  return {
    min: typeof config.minAngle === 'number' ? config.minAngle : -45,
    max: typeof config.maxAngle === 'number' ? config.maxAngle : 45,
  };
}

export default function useServoCamera({ angle, dispatch, pipeline, ptzControls, recordControlIntent, roverId }) {
  const dockTelemetry = useTelemetrySelector(roverId, selectDockTelemetry, dockTelemetryEqual);
  const cameraLocked = Boolean(dockTelemetry.cameraLocked);
  const servoAngleRef = useRef(initialControlState.camera.angle);

  useEffect(() => {
    const config = pipeline.servoConfig;
    if (!config) {
      dispatch({ type: 'control/set-camera-config', payload: { config: null } });
      servoAngleRef.current = null;
      return;
    }
    const { min, max } = servoRange(config);
    const base = typeof config.homeAngle === 'number' ? config.homeAngle : (min + max) / 2;
    const preserved =
      typeof servoAngleRef.current === 'number' ? clamp(servoAngleRef.current, min, max) : null;
    const nextAngle = preserved != null ? preserved : clamp(base, min, max);
    dispatch({
      type: 'control/set-camera-config',
      payload: { config, angle: nextAngle },
    });
    servoAngleRef.current = nextAngle;
  }, [dispatch, pipeline.servoConfig]);

  useEffect(() => {
    if (typeof angle === 'number') servoAngleRef.current = angle;
  }, [angle]);

  const setServoAngle = useCallback(
    (value) => {
      /*
        Absolute servo positions belong only to rover hardware. PTZ zoom now
        enters through setCameraAxisIntent as a signed held velocity, so this
        function must not infer zoom direction by comparing unrelated absolute
        angle values from camera controls.
      */
      if (!pipeline.servoConfig) return;
      if (cameraLocked) return;
      const { min, max } = servoRange(pipeline.servoConfig);
      const clamped = clamp(value, min, max);
      dispatch({ type: 'control/set-camera-angle', payload: clamped });
      pipeline.sendServoAngle(clamped);
      servoAngleRef.current = clamped;
      recordControlIntent();
    },
    [cameraLocked, dispatch, pipeline, recordControlIntent],
  );

  const nudgeServo = useCallback(
    (delta = 0) => {
      if (ptzControls.isActive) {
        /*
          A PTZ camera has no absolute browser-side servo angle. Treat a nudge
          as held zoom direction and, importantly, preserve zero as an explicit
          release. The previous fallback converted nudgeServo(0) into a positive
          default step, so releasing the mobile zoom button could zoom in again.
        */
        ptzControls.setZoomIntent(delta);
        recordControlIntent();
        return;
      }
      const config = pipeline.servoConfig;
      if (!config) return;
      const step = typeof delta === 'number' && delta !== 0 ? delta : config?.nudgeDegrees || 1;
      const baseline =
        typeof servoAngleRef.current === 'number'
          ? servoAngleRef.current
          : typeof config?.homeAngle === 'number'
          ? config.homeAngle
          : 0;
      setServoAngle(baseline + step);
    },
    [pipeline.servoConfig, ptzControls, recordControlIntent, setServoAngle],
  );

  const setCameraAxisIntent = useCallback(
    (direction = 0) => {
      /*
        Keyboard, touch, and gamepad all need an explicit way to say that a
        camera axis returned to neutral. Rover servos remain position/nudge
        based, so returning false tells those callers to continue through their
        existing rover implementation without introducing PTZ rules there.
      */
      if (!ptzControls.isActive) return false;
      ptzControls.setZoomIntent(direction);
      /*
        Do not dispatch recordControlIntent here. Gamepads publish their neutral
        and held axes every animation frame; the PTZ adapter deduplicates state
        and owns its 250 ms heartbeat, so a React reducer update per frame would
        add churn without representing a new user action.
      */
      return true;
    },
    [ptzControls],
  );

  const setCameraPrecisionMode = useCallback((active) => {
    /*
      This action only changes how the browser chooses servo increments. The Pi
      already accepts decimal angle targets, so no server or rover command shape
      changes are needed for precision camera mode.
    */
    dispatch({ type: 'control/set-camera-precision-mode', payload: Boolean(active) });
  }, [dispatch]);

  return { setServoAngle, nudgeServo, setCameraAxisIntent, setCameraPrecisionMode };
}
