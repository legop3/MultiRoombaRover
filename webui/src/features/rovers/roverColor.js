// Rover Color Utility
// Purpose: Maps rover identity/state to deterministic UI color choices. Scope: Supplies shared color resolution helpers for lists, badges, and overlays.
import { hexToRgb, rgba } from '../../lib/colors.js';

const HEX_RE = /^#[0-9A-Fa-f]{6}$/;

export function normalizeRoverColor(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw || !HEX_RE.test(raw)) return null;
  return raw.toUpperCase();
}

// Tint for a rover's label or a panel about it. Text color is left to the name
// itself, since panels also hold text that is not the rover's name.
export function roverNameChromeStyle(colors, alpha = 0.2) {
  const rgb = hexToRgb(normalizeRoverColor(colors?.background));
  if (!rgb) return undefined;
  return {
    borderColor: rgba(rgb, 0.65),
    backgroundColor: rgba(rgb, alpha),
  };
}

export function roverTextColor(colors) {
  return normalizeRoverColor(colors?.text) || '#FFFFFF';
}

export function displayDriverNameStyle(colors) {
  // Driving nothing: keep the surrounding text style.
  if (!colors) return undefined;
  const rgb = hexToRgb(normalizeRoverColor(colors.background));
  return {
    backgroundColor: rgb ? rgba(rgb, 0.9) : undefined,
    color: roverTextColor(colors),
  };
}

export function roverSwatchStyle(colors) {
  const background = normalizeRoverColor(colors?.background);
  return background ? { backgroundColor: background } : undefined;
}
