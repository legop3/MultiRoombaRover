// Video Filters
// Purpose: Defines the operator video filters once for settings, shortcuts and media rendering.
// Scope: List order is also the order the cycle shortcut steps through.
import { VIDEO_SETTINGS_DEFAULTS } from '../core/settings/namespaces.js';

export const VIDEO_FILTERS = [
  // The empty style keeps the browser's native presentation untouched when the scene has usable color.
  { key: 'none', label: 'Color', style: '' },
  // Grayscale is the most reliable way to remove the pink cast from a no-IR-filter camera
  // because it depends on luminance instead of trying to guess the original scene colors.
  { key: 'grayscale', label: 'Gray', style: 'grayscale(1) contrast(1.08)' },
  // Greenscale is a CSS tint over grayscale rather than canvas processing. That keeps latency
  // low, works for both <video> and snapshot <img>, and avoids interfering with WebRTC playback.
  {
    key: 'greenscale',
    label: 'Green',
    style: 'grayscale(1) sepia(1) hue-rotate(70deg) saturate(2.2) brightness(0.95) contrast(1.1)',
  },
];

export function normalizeVideoFilter(value) {
  // Settings persist in a browser cookie and can hold stale or hand-edited values.
  return VIDEO_FILTERS.some((filter) => filter.key === value) ? value : VIDEO_SETTINGS_DEFAULTS.colorFilter;
}

export function getVideoFilterStyle(value) {
  const key = normalizeVideoFilter(value);
  return VIDEO_FILTERS.find((filter) => filter.key === key).style;
}

export function nextVideoFilter(value) {
  // Wrapping makes the shortcut a single-key cycle, which is faster while driving than separate keys.
  const index = VIDEO_FILTERS.findIndex((filter) => filter.key === normalizeVideoFilter(value));
  return VIDEO_FILTERS[(index + 1) % VIDEO_FILTERS.length].key;
}
