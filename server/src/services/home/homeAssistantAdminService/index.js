// Home Assistant Administration Service
// Purpose: Supplies the Home Assistant settings page with live status, device and entity choices, and button detection.
// Scope: Read-only helpers; saving stays with the ordinary administrative configuration service.
const io = require('../../../globals/io');
const logger = require('../../../globals/logger').child('homeAssistantAdminService');
const { requireLockdownAdministrator } = require('../../admin/adminConfigurationService');
const ha = require('../homeAssistantService');
const publisher = require('../homeAssistantPublisherService');
const { sleep } = require('../../../helpers/sleep');
const { REPLAY_WINDOW_MS, parseKey, subscribeToPresses } = require('../homeAssistantService/deviceTriggers');

const LISTEN_DURATION_MS = 60000;
const connection = ha.homeAssistantConnection;

function getStatus() {
  return {
    enabled: ha.enabled,
    connected: ha.isConnected(),
    error: ha.getConnectionError(),
    buttonErrors: ha.getButtonErrors(),
    published: publisher.getStatus(),
  };
}

async function getCatalog() {
  const [states, devices] = await Promise.all([
    connection.request({ type: 'get_states' }),
    ha.listButtonDevices(),
  ]);
  return {
    devices,
    entities: states
      .map(({ entity_id: id, attributes }) => ({ id, name: attributes.friendly_name || id }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// Reports every device button and event entity pressed until the returned
// function is called, so an administrator can identify a real button.
async function listenForPresses(onPress) {
  const { devices, entities } = await getCatalog();
  const eventIds = entities.map(({ id }) => id).filter((id) => id.startsWith('event.'));
  const names = new Map(entities.map(({ id, name }) => [id, name]));
  const buttons = devices.flatMap((device) => device.triggers.map(({ key, label }) => ({ key, label: `${device.name}: ${label}` })));
  const triggers = buttons.map(({ key }, index) => ({ ...parseKey(key), id: String(index) }));
  if (eventIds.length) triggers.push({ platform: 'state', entity_id: eventIds, id: 'event' });
  if (!triggers.length) throw new Error('Home Assistant has no devices with buttons');
  return subscribeToPresses(connection, triggers, ({ variables: { trigger } }) => {
    if (trigger.id !== 'event') {
      const { key, label } = buttons[Number(trigger.id)];
      onPress({ deviceTrigger: key, label });
      return;
    }
    const from = trigger.from_state?.state;
    const to = trigger.to_state;
    if (!to || !from || from === 'unavailable' || from === to.state || to.state === 'unavailable') return;
    const value = to.attributes.event_type;
    onPress({ entityId: trigger.entity_id, stateEquals: value, label: `${names.get(trigger.entity_id)}: ${value}` });
  });
}

io.on('connection', (socket) => {
  let stopListening = null;

  function endListening() {
    stopListening?.();
    stopListening = null;
  }

  async function startListening() {
    endListening();
    let stopped = false;
    let unsubscribe = null;
    const stop = () => {
      stopped = true;
      clearTimeout(timer);
      unsubscribe?.();
    };
    const timer = setTimeout(stop, LISTEN_DURATION_MS);
    stopListening = stop;
    unsubscribe = await listenForPresses((press) => {
      if (!stopped) socket.emit('homeAssistantAdmin:press', press);
    });
    // The page may have closed while Home Assistant was still answering.
    if (stopped) unsubscribe();
    // Only tell the administrator to press once presses will be reported.
    await sleep(REPLAY_WINDOW_MS);
    return { durationMs: LISTEN_DURATION_MS };
  }

  const handlers = {
    'homeAssistantAdmin:status': () => getStatus(),
    'homeAssistantAdmin:catalog': getCatalog,
    'homeAssistantAdmin:listen': startListening,
    'homeAssistantAdmin:stopListening': endListening,
  };
  Object.entries(handlers).forEach(([eventName, handler]) => {
    socket.on(eventName, async (payload, cb = () => {}) => {
      try {
        requireLockdownAdministrator(socket);
        cb({ success: true, ...await handler() });
      } catch (err) {
        logger.warn('Home Assistant administration request failed', { eventName, error: err.message });
        cb({ error: err.message });
      }
    });
  });
  socket.once('disconnect', endListening);
});
