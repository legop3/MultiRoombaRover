// Network Events
// Purpose: Names which recorded connection events count as an interruption and which fields viewers may see.
function isInterruption(event) {
  return event.kind === 'drop' || event.kind === 'stall' || event.kind.endsWith(':drop') || event.kind.endsWith(':timeout');
}

function publicEvents(events, from) {
  return events.filter(e => e.ts > from).map(({ ts, kind, source, reason, tab, name }) => ({ ts, kind, source, reason, tab, name }));
}

module.exports = { isInterruption, publicEvents };
