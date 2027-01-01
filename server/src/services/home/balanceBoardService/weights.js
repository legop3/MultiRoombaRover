// Balance Board Weights
// Purpose: Converts and combines the four corner readings, in kilograms.
const CORNER_KEYS = ['topRight', 'bottomRight', 'topLeft', 'bottomLeft'];

function roundedWeight(value) {
  return Math.round(Math.max(0, Number(value) || 0) * 100) / 100;
}

function cornerWeightsKg(corners = {}) {
  // Preserve wiiuse's factory-calibrated load cells in kilograms. The separate
  // admin zero calibration below is an installation baseline layered on top of
  // this factory conversion; it must never replace the hardware calibration.
  return {
    topRight: roundedWeight((Number(corners.topRight) || 0) / 100),
    bottomRight: roundedWeight((Number(corners.bottomRight) || 0) / 100),
    topLeft: roundedWeight((Number(corners.topLeft) || 0) / 100),
    bottomLeft: roundedWeight((Number(corners.bottomLeft) || 0) / 100),
  };
}

// A null baseline means the board was never zeroed.
function subtractZero(rawCorners, baseline) {
  return Object.fromEntries(CORNER_KEYS.map((key) => [
    key,
    roundedWeight(Math.max(0, rawCorners[key] - (baseline?.[key] ?? 0))),
  ]));
}

function totalCornerWeight(corners) {
  return roundedWeight(CORNER_KEYS.reduce((total, key) => total + corners[key], 0));
}

module.exports = { CORNER_KEYS, roundedWeight, cornerWeightsKg, subtractZero, totalCornerWeight };
