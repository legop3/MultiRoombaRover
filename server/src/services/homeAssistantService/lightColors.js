// Light Colors
// Purpose: Converts requested colours to the RGB values Home Assistant expects and picks random vivid ones.
function hexToRgbColor(hex) {
  const raw = String(hex || '').trim();
  const normalized = raw.startsWith('#') ? raw.slice(1) : raw;
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(normalized)) return null;
  const expanded =
    normalized.length === 3
      ? normalized
          .split('')
          .map((char) => char + char)
          .join('')
      : normalized;
  return [
    Number.parseInt(expanded.slice(0, 2), 16),
    Number.parseInt(expanded.slice(2, 4), 16),
    Number.parseInt(expanded.slice(4, 6), 16),
  ];
}

function normalizeRgbColor(color) {
  const rawColor = typeof color === 'string' ? hexToRgbColor(color) : color;
  if (!Array.isArray(rawColor) || rawColor.length !== 3) {
    throw new Error('rgbColor hex string or [r,g,b] array required');
  }

  // The browser sends hex because it is the simplest React/CSS format, while the
  // scenes and disco use arrays. Home Assistant wants rgb_color.
  return rawColor.map((value) => {
    const next = Number(value);
    if (Number.isNaN(next)) return 0;
    return Math.max(0, Math.min(255, Math.round(next)));
  });
}

function createBrightRandomRgbColor() {
  // A completely random RGB triplet frequently produces colors that are very
  // dark, gray, or visually indistinguishable from a bulb being off. Choosing
  // a random hue at full saturation and brightness still gives every bulb a
  // genuinely random color while keeping the requested room effect vivid.
  const hueSegment = Math.random() * 6;
  const segmentIndex = Math.floor(hueSegment);
  const risingChannel = Math.round((hueSegment - segmentIndex) * 255);
  const fallingChannel = 255 - risingChannel;

  switch (segmentIndex) {
    case 0: return [255, risingChannel, 0];
    case 1: return [fallingChannel, 255, 0];
    case 2: return [0, 255, risingChannel];
    case 3: return [0, fallingChannel, 255];
    case 4: return [risingChannel, 0, 255];
    default: return [255, 0, fallingChannel];
  }
}

module.exports = { normalizeRgbColor, createBrightRandomRgbColor };
