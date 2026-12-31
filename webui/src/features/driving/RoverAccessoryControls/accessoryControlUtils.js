// Shared limits and styling for every accessory control type.

export function integerBound(value, fallback) {
  return Number.isInteger(value) ? value : fallback;
}

export function clampInteger(value, minimum, maximum) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return minimum;
  return Math.min(maximum, Math.max(minimum, Math.round(numeric)));
}

export const CARD_CLASS = 'mobile-touch-control rounded-xl border-2 px-2 py-1 text-slate-50';
export const DISABLED_CLASS = 'disabled:cursor-not-allowed disabled:opacity-40';
