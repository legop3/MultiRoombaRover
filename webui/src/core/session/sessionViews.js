// Session Views
// Purpose: Shares session selectors used by more than one component.
export function selectOwnRoverColor(state) {
  const roverId = String(state.session?.assignment?.roverId || '').trim();
  if (!roverId) return null;
  const roster = Array.isArray(state.session?.roster) ? state.session.roster : [];
  const rover = roster.find((entry) => String(entry?.id) === roverId);
  return rover?.colors?.background || null;
}
