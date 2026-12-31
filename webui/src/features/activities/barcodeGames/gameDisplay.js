// Barcode Game Display Helpers
// Purpose: Normalizes the shared display contract sent by server game modules.
// Scope: Keeps the scanner page and Activities panel agreeing on timers and section content.
export function formatTimer(endsAt, now) {
  if (!Number.isFinite(endsAt)) return '';
  const totalSeconds = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return minutes > 0 ? `${minutes}:${String(seconds).padStart(2, '0')}` : `${seconds}s`;
}

function getSectionItemText(item) {
  // Game modules may send section items as simple strings or as objects with a
  // status flag, so games can stay lightweight until they need per-row state
  // like scan quest's active route item.
  if (typeof item === 'string') return item;
  if (!item || typeof item !== 'object') return '';
  return String(item.label || item.value || item.text || '').trim();
}

export function normalizeDisplaySections(sections) {
  if (!Array.isArray(sections)) return [];

  // Games describe their own rich status through display.sections. Renderers
  // only normalize the shape enough to survive a malformed server payload,
  // which keeps game-specific logic out of the UI.
  return sections
    .map((section) => ({
      title: String(section?.title || '').trim(),
      items: Array.isArray(section?.items)
        ? section.items
            .map((item) => ({
              text: getSectionItemText(item),
              status: typeof item === 'object' && item ? item.status : null,
            }))
            .filter((item) => item.text)
        : [],
    }))
    .filter((section) => section.title || section.items.length);
}
