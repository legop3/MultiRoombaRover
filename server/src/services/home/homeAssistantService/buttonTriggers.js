// Home Assistant Button Triggers
// Purpose: Follows the source of each mapped button and publishes an event when it is pressed.
const { publishEvent } = require('../../core/eventBus');
const { HA_BUTTON_EVENT_TYPE } = require('./state');
const { encodeSignal, decodeSignal, readEntityChange, readMqttFields, listDeviceTriggers } = require('./signals');

const RETRY_DELAY_MS = 30000;

function createButtonTriggers({ logger, connection }) {
  let mappings = [];
  // One subscription per source: several buttons often share an MQTT topic.
  const subscriptions = new Map();
  const errors = new Map();
  const lastPressed = new Map();
  const lastFired = new Map();
  // Last state per entity. An entity without one has not been observed yet,
  // and its first state is never a press.
  const baselines = new Map();
  let retryTimer = null;

  function getSource(signal) {
    const [type, ...parts] = decodeSignal(signal);
    if (type === 'mqtt') return { type, key: `mqtt ${parts[0]}`, topic: parts[0] };
    if (type === 'device') return { type, key: signal, deviceId: parts[0], signal };
    return { type, entityId: parts[0] };
  }

  const getSources = (type) => mappings.flatMap(({ signal }) => {
    try {
      const source = getSource(signal);
      return source.type === type ? [source] : [];
    } catch {
      return [];
    }
  });

  function handlePress(signal) {
    const now = Date.now();
    for (const mapping of mappings) {
      if (mapping.signal !== signal) continue;
      lastPressed.set(signal, now);
      const key = `${signal} ${mapping.action}`;
      if (now - (lastFired.get(key) || 0) < mapping.cooldownMs) continue;
      lastFired.set(key, now);
      logger.info('Home Assistant button action fired', { action: mapping.action, button: mapping.name });
      publishEvent({
        source: 'homeAssistant',
        type: HA_BUTTON_EVENT_TYPE,
        payload: { buttonId: mapping.action, action: mapping.action, firedAt: now, button: mapping.name },
      });
    }
  }

  async function openSource(source) {
    if (source.type === 'mqtt') {
      return connection.subscribe({ type: 'mqtt/subscribe', topic: source.topic }, ({ payload, retain }) => {
        // A stored message is an old press being replayed.
        if (retain || !subscriptions.has(source.key)) return;
        for (const [field, value] of readMqttFields(payload)) {
          handlePress(encodeSignal('mqtt', source.topic, field, value));
        }
      });
    }
    const match = (await listDeviceTriggers(connection.request, source.deviceId))
      .find(({ signal }) => signal === source.signal);
    if (!match) throw new Error('The device no longer offers this button');
    return connection.subscribe({ type: 'subscribe_trigger', trigger: match.trigger }, () => {
      if (subscriptions.has(source.key)) handlePress(source.signal);
    });
  }

  async function follow(source) {
    const subscription = { unsubscribe: null };
    subscriptions.set(source.key, subscription);
    try {
      const unsubscribe = await openSource(source);
      if (subscriptions.get(source.key) === subscription) {
        subscription.unsubscribe = unsubscribe;
        errors.delete(source.key);
      } else {
        unsubscribe();
      }
    } catch (err) {
      if (subscriptions.get(source.key) !== subscription) return;
      // Integrations can still be loading right after Home Assistant starts.
      subscriptions.delete(source.key);
      errors.set(source.key, err.message);
      logger.warn('Failed to follow Home Assistant button', { source: source.key, error: err.message });
      clearTimeout(retryTimer);
      retryTimer = setTimeout(syncSources, RETRY_DELAY_MS);
    }
  }

  function syncSources() {
    if (!connection.isConnected()) return;
    const wanted = new Map([...getSources('mqtt'), ...getSources('device')].map((source) => [source.key, source]));
    for (const [key, subscription] of subscriptions) {
      if (wanted.has(key)) continue;
      subscriptions.delete(key);
      subscription.unsubscribe?.();
    }
    for (const [key, source] of wanted) {
      if (!subscriptions.has(key)) follow(source);
    }
  }

  function configure(buttons = []) {
    mappings = buttons;
    errors.clear();
    syncSources();
  }

  const getEntityIds = () => Array.from(new Set(getSources('entity').map(({ entityId }) => entityId)));

  function handleSnapshot(snapshot) {
    for (const entityId of getEntityIds()) {
      const { state, attributes } = snapshot[entityId] || {};
      const signal = readEntityChange(entityId, baselines.get(entityId), state, attributes);
      baselines.set(entityId, state);
      if (signal) handlePress(signal);
    }
  }

  function getStatus() {
    return Object.fromEntries(mappings.map(({ signal }) => {
      let error = null;
      try {
        error = errors.get(getSource(signal).key) || null;
      } catch (err) {
        error = err.message;
      }
      return [signal, { error, lastPressedAt: lastPressed.get(signal) || null }];
    }));
  }

  return {
    configure,
    handleSnapshot,
    getEntityIds,
    getStatus,
    start: syncSources,
    stop() {
      // A press missed while offline must not fire after reconnecting.
      clearTimeout(retryTimer);
      subscriptions.clear();
      baselines.clear();
    },
  };
}

module.exports = { createButtonTriggers };
