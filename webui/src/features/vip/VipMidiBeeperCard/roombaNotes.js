// Roomba Note Units
// Purpose: Clamps and converts notes and durations to what the Roomba song command accepts.
import {
  PRACTICAL_MIN_NOTE_TICKS,
  ROOMBA_DURATION_TICK_MS,
  ROOMBA_NOTE_MAX,
  ROOMBA_NOTE_MIN,
} from './constants.js';

export function clamp(value, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return min;
  return Math.max(min, Math.min(max, number));
}

export function clampRoombaNote(note) {
  return clamp(Math.round(note), ROOMBA_NOTE_MIN, ROOMBA_NOTE_MAX);
}

export function clampRoombaDurationTicks(ticks) {
  return clamp(Math.round(ticks), 1, 255);
}

export function clampPracticalDurationTicks(ticks) {
  return clamp(Math.round(ticks), PRACTICAL_MIN_NOTE_TICKS, 255);
}

export function roombaTicksToMs(ticks) {
  return clampRoombaDurationTicks(ticks) * ROOMBA_DURATION_TICK_MS;
}

export function getNow() {
  return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
}
