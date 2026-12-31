// Tilt Speed Helpers
// Purpose: Converts the saved 1-100 keyboard tilt speed to and from the repeat interval that drives the servo.
import { INPUT_SETTINGS_DEFAULTS } from '../../settings/namespaces.js';

const TILT_INTERVAL_MIN = 5;
const TILT_INTERVAL_MAX = 500;
const TILT_SPEED_MIN = 1;
const TILT_SPEED_MAX = 100;

function clampTiltInterval(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(TILT_INTERVAL_MIN, Math.min(TILT_INTERVAL_MAX, num));
}

export function clampTiltSpeed(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(TILT_SPEED_MIN, Math.min(TILT_SPEED_MAX, num));
}

export function mapTiltSpeedToInterval(speed) {
  const clampedSpeed = clampTiltSpeed(speed, speed);
  const ratio = (clampedSpeed - TILT_SPEED_MIN) / (TILT_SPEED_MAX - TILT_SPEED_MIN);
  const interval = TILT_INTERVAL_MAX - ratio * (TILT_INTERVAL_MAX - TILT_INTERVAL_MIN);
  return Math.round(interval);
}

function mapTiltIntervalToSpeed(interval) {
  const clampedInterval = clampTiltInterval(interval, interval);
  const ratio = (TILT_INTERVAL_MAX - clampedInterval) / (TILT_INTERVAL_MAX - TILT_INTERVAL_MIN);
  const speed = TILT_SPEED_MIN + ratio * (TILT_SPEED_MAX - TILT_SPEED_MIN);
  return Math.round(speed);
}

// The speed the user saved, or the one matching an interval saved without a speed.
export function resolveTiltSpeed(keyboardSettings) {
  const fallback = INPUT_SETTINGS_DEFAULTS.keyboard.tiltSpeed;
  const { tiltSpeed, tiltIntervalMs } = keyboardSettings ?? {};
  if (typeof tiltSpeed === 'number') return clampTiltSpeed(tiltSpeed, fallback);
  if (typeof tiltIntervalMs === 'number') return clampTiltSpeed(mapTiltIntervalToSpeed(tiltIntervalMs), fallback);
  return fallback;
}
