// Motion State
// Purpose: The neutral drive/motor values and comparisons shared by the keyboard and gamepad managers.
export const ZERO_VECTOR = { x: 0, y: 0, boost: false };
export const ZERO_AUX = { main: 0, side: 0, vacuum: 0 };

export function areVectorsEqual(a, b) {
  return a.x === b.x && a.y === b.y && a.boost === b.boost;
}

export function areAuxEqual(a, b) {
  return a.main === b.main && a.side === b.side && a.vacuum === b.vacuum;
}
