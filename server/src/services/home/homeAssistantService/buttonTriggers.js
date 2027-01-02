// Home Assistant Button Triggers
// Purpose: Watches the configured device buttons and entities and publishes an event when one is pressed.
const { publishEvent } = require('../../core/eventBus');
const { HA_BUTTON_EVENT_TYPE } = require('./state');
const { resolveDeviceTrigger, subscribeToPresses } = require('./deviceTriggers');

const RETRY_DELAY_MS = 30000;
// The state of these entities is the time of their last press, and "unknown"
// only means they have never been pressed.
const PRESS_TIME_DOMAINS = new Set(['event', 'button', 'input_button']);

function createButtonTriggers({ logger, connection }) {
  let mappings = [];
  const subscriptions = new Map();
  const errors = new Map();
  const lastFired = new Map();
  // Last real state per entity. An entity without one has not been observed
  // yet, and its first state is never a press.
  const baselines = new Map();
  let retryTimer = null;

  function fire(mapping, details) {
    const now = Date.now();
    const cooldownKey = [mapping.deviceTrigger, mapping.entityId, mapping.stateEquals, mapping.action].join('|');
    if (now - (lastFired.get(cooldownKey) || 0) < (mapping.cooldownMs || 0)) return;
    lastFired.set(cooldownKey, now);
    logger.info('Home Assistant button action fired', { action: mapping.action, ...details });
    publishEvent({
      source: 'homeAssistant',
      type: HA_BUTTON_EVENT_TYPE,
      payload: { buttonId: mapping.action, action: mapping.action, firedAt: now, ...details },
    });
  }

  async function subscribeDevice(key) {
    const subscription = { unsubscribe: null };
    subscriptions.set(key, subscription);
    try {
      const trigger = await resolveDeviceTrigger(connection, key);
      const unsubscribe = await subscribeToPresses(connection, trigger, () => {
        if (subscriptions.get(key) !== subscription) return;
        mappings.filter((mapping) => mapping.deviceTrigger === key)
          .forEach((mapping) => fire(mapping, { deviceTrigger: key }));
      });
      if (subscriptions.get(key) === subscription) {
        subscription.unsubscribe = unsubscribe;
        errors.delete(key);
      } else {
        unsubscribe();
      }
    } catch (err) {
      if (subscriptions.get(key) !== subscription) return;
      // Integrations can still be loading right after Home Assistant starts.
      subscriptions.delete(key);
      errors.set(key, err.message);
      logger.warn('Failed to watch Home Assistant button', { deviceTrigger: key, error: err.message });
      clearTimeout(retryTimer);
      retryTimer = setTimeout(syncDevices, RETRY_DELAY_MS);
    }
  }

  function syncDevices() {
    if (!connection.isConnected()) return;
    const wanted = new Set(mappings.map((mapping) => mapping.deviceTrigger).filter(Boolean));
    for (const [key, subscription] of subscriptions) {
      if (wanted.has(key)) continue;
      subscriptions.delete(key);
      subscription.unsubscribe?.();
    }
    for (const key of wanted) {
      if (!subscriptions.has(key)) subscribeDevice(key);
    }
  }

  function configure(buttons = []) {
    mappings = buttons;
    errors.clear();
    syncDevices();
  }

  function isPress(entityId, previous, state) {
    if (previous === undefined || previous === state) return false;
    return previous !== 'unknown' || PRESS_TIME_DOMAINS.has(entityId.split('.')[0]);
  }

  function handleSnapshot(snapshot) {
    const pressed = new Set();
    for (const entityId of new Set(mappings.map((mapping) => mapping.entityId).filter(Boolean))) {
      const state = snapshot[entityId]?.state;
      // Coming back from unavailable restores an old state instead of a press.
      if (state === undefined || state === 'unavailable') {
        baselines.delete(entityId);
        continue;
      }
      if (isPress(entityId, baselines.get(entityId), state)) pressed.add(entityId);
      baselines.set(entityId, state);
    }
    for (const mapping of mappings) {
      if (!pressed.has(mapping.entityId)) continue;
      const { state, attributes } = snapshot[mapping.entityId];
      const value = mapping.entityId.startsWith('event.') ? attributes.event_type : state;
      if (mapping.stateEquals && mapping.stateEquals !== String(value)) continue;
      fire(mapping, { entityId: mapping.entityId, state: value });
    }
  }

  return {
    configure,
    handleSnapshot,
    getEntityIds: () => mappings.map((mapping) => mapping.entityId).filter(Boolean),
    getErrors: () => Object.fromEntries(errors),
    start: syncDevices,
    stop() {
      // A press missed while offline must not fire after reconnecting.
      clearTimeout(retryTimer);
      subscriptions.clear();
      baselines.clear();
    },
  };
}

module.exports = { createButtonTriggers };
