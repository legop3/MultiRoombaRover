// Home Assistant Entity Feed
// Purpose: Keeps live state for only the entities that server features have asked to follow.
// Scope: Turns Home Assistant's compressed updates back into ordinary state objects.
const RESUBSCRIBE_DELAY_MS = 50;
const RETRY_DELAY_MS = 5000;

const toIso = (seconds) => new Date(seconds * 1000).toISOString();

// Updates use short keys: s state, a attributes, lc last_changed, lu last_updated.
function applyValues(previous, values) {
  const next = { ...previous };
  if ('s' in values) next.state = values.s;
  if ('a' in values) next.attributes = { ...previous.attributes, ...values.a };
  // lu is only sent when it differs from lc.
  if (values.lc) next.last_changed = next.last_updated = toIso(values.lc);
  if (values.lu) next.last_updated = toIso(values.lu);
  return next;
}

function applyEvent(entities, event) {
  const next = { ...entities };
  for (const [id, values] of Object.entries(event.a || {})) {
    next[id] = applyValues({ entity_id: id, attributes: {} }, values);
  }
  for (const id of event.r || []) delete next[id];
  for (const [id, change] of Object.entries(event.c || {})) {
    if (!next[id]) continue;
    const updated = applyValues(next[id], change['+'] || {});
    if (change['-']?.a) {
      updated.attributes = { ...updated.attributes };
      for (const key of change['-'].a) delete updated.attributes[key];
    }
    next[id] = updated;
  }
  return next;
}

function createEntityFeed({ logger, connection, onSnapshot }) {
  const watched = new Map();
  let active = null;
  let timer = null;

  function schedule(delayMs = RESUBSCRIBE_DELAY_MS) {
    clearTimeout(timer);
    timer = setTimeout(refresh, delayMs);
  }

  // Each feature replaces its own list; the subscription covers all of them.
  function watch(owner, entityIds) {
    watched.set(owner, entityIds.filter(Boolean));
    schedule();
  }

  async function refresh() {
    if (!connection.isConnected()) return;
    const ids = Array.from(new Set(Array.from(watched.values()).flat())).sort();
    const key = ids.join(',');
    if (active?.key === key) return;

    // The old snapshot stays in use until the new subscription delivers its own,
    // so changing the list never makes devices look unavailable.
    const previous = active;
    const feed = { key, entities: {}, unsubscribe: null };
    active = feed;
    previous?.unsubscribe?.();
    if (!ids.length) {
      // Home Assistant treats an empty list as a request for every entity.
      onSnapshot({});
      return;
    }
    try {
      const unsubscribe = await connection.subscribe({ type: 'subscribe_entities', entity_ids: ids }, (event) => {
        if (active !== feed) return;
        feed.entities = applyEvent(feed.entities, event);
        onSnapshot(feed.entities);
      });
      if (active === feed) feed.unsubscribe = unsubscribe;
      else unsubscribe();
    } catch (err) {
      if (active !== feed) return;
      logger.warn('Failed to follow Home Assistant entities', err.message);
      active = null;
      schedule(RETRY_DELAY_MS);
    }
  }

  return {
    watch,
    start: () => schedule(0),
    stop() {
      clearTimeout(timer);
      active = null;
    },
  };
}

module.exports = { createEntityFeed };
