// Converts between the on/off values the UI sends and the ones this camera's API uses.
function spotlightCameraStateForLogicalOn(logicalOn) {
  return Boolean(logicalOn) ? 1 : 0;
}

function normalizeSpotlightState(light) {
  if (!light || typeof light !== 'object') return light || null;
  return { ...light, on: isSpotlightOn(light) };
}

function isSpotlightOn(light = {}) {
  const raw = light?.state;
  let rawOn = false;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    rawOn = !['', '0', 'off', 'false'].includes(normalized);
  } else {
    rawOn = Boolean(Number(raw));
  }
  return rawOn;
}

function normalizeSpotlightPayloadState(rawState) {
  /*
    Socket payloads can arrive as booleans, numbers, or strings depending on
    which control path produced them. Boolean("0") is true in JavaScript, so do
    an explicit conversion here before building the Reolink payload.
  */
  if (typeof rawState === 'string') {
    const normalized = rawState.trim().toLowerCase();
    if (['1', 'on', 'true', 'yes'].includes(normalized)) return true;
    if (['0', 'off', 'false', 'no'].includes(normalized)) return false;
  }
  return Boolean(Number(rawState));
}

function normalizeIrState(rawState) {
  /*
    Reolink accepts exactly Auto, On, and Off for this camera's IR LED control.
    Normalize UI payloads at the server boundary so keyboard, mobile, and any
    future direct socket callers all hit the same camera API contract.
  */
  const normalized = String(rawState || '').trim().toLowerCase();
  if (normalized === 'on' || normalized === '1' || normalized === 'true') return 'On';
  if (normalized === 'off' || normalized === '0' || normalized === 'false') return 'Off';
  return 'Auto';
}

module.exports = {
  spotlightCameraStateForLogicalOn,
  normalizeSpotlightState,
  isSpotlightOn,
  normalizeSpotlightPayloadState,
  normalizeIrState,
};
