// Gamepad Camera Stick
// Purpose: Turns the camera stick position into servo angles, as a speed or as a direct position.
function advanceCameraAngle(currentAngle, axisValue, sensitivity, elapsedMs, limits) {
  /* Velocity camera state must never accumulate beyond the physical servo limits. Otherwise a
     long hold at an endpoint creates an invisible overshoot that has to unwind before reversing. */
  const min = Number.isFinite(limits?.min) ? limits.min : -45;
  const max = Number.isFinite(limits?.max) ? limits.max : 45;
  const baseline = Number.isFinite(currentAngle) ? currentAngle : (min + max) / 2;
  const safeElapsedMs = Math.max(0, Math.min(50, Number(elapsedMs) || 0));
  const degreesPerSecond = Math.max(1, Math.min(180, Number(sensitivity) || 60));
  const candidate = baseline + axisValue * degreesPerSecond * (safeElapsedMs / 1000);
  return Math.max(min, Math.min(max, candidate));
}

export function createCameraStick() {
  let lastAngle = null;
  let lastMovedAt = 0;

  return function moveCameraStick({ axisValue, calibration, config, currentAngle, setAngle }) {
    if (!config) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const cameraMode = calibration?.cameraMode ?? 'velocity';
    const sensitivity = calibration?.cameraSensitivity ?? 60;
    const min = typeof config.minAngle === 'number' ? config.minAngle : -45;
    const max = typeof config.maxAngle === 'number' ? config.maxAngle : 45;
    if (cameraMode === 'velocity') {
      if (Math.abs(axisValue) <= 0.001) {
        /* Neutral is the safe synchronization point: no controller motion is being integrated, so
           an angle changed by another UI can replace our accumulator without causing jitter. */
        if (typeof currentAngle === 'number') lastAngle = currentAngle;
        lastMovedAt = now;
        return;
      }
      const dt = Math.min(50, now - lastMovedAt || 16);
      const baseline =
        typeof lastAngle === 'number'
          ? lastAngle
          : typeof currentAngle === 'number'
          ? currentAngle
          : typeof config.homeAngle === 'number'
          ? config.homeAngle
          : 0;
      const nextAngle = advanceCameraAngle(baseline, axisValue, sensitivity, dt, { min, max });
      setAngle(nextAngle);
      lastAngle = nextAngle;
      lastMovedAt = now;
      return;
    }
    const home = typeof config.homeAngle === 'number' ? config.homeAngle : (min + max) / 2;
    const angle =
      axisValue < 0
        ? home + axisValue * (home - min)
        : home + axisValue * (max - home);
    if (
      typeof lastAngle === 'number' &&
      Math.abs(lastAngle - angle) < 0.35 &&
      now - lastMovedAt < 80
    ) {
      return;
    }
    lastMovedAt = now;
    lastAngle = angle;
    setAngle(angle);
  };
}
