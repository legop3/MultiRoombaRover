// Home Assistant Publisher Service
// Purpose: Publishes this server and its rovers as Home Assistant devices, and runs the commands sent back.
// Scope: Uses MQTT discovery through the existing Home Assistant connection, so no broker login is needed.
const logger = require('../../../globals/logger').child('homeAssistantPublisherService');
const { loadConfig, registerConfigurationHandler } = require('../../../configuration');
const { homeAssistantConnection: connection, homeAssistantEvents } = require('../homeAssistantService');
const {
  serverEntities,
  roverEntities,
  getServerState,
  getRovers,
  serverCommands,
  roverCommands,
} = require('./devices');

const UPDATE_INTERVAL_MS = 1000;
// Frequent enough that the entity appears soon after it is first created.
const HEARTBEAT_INTERVAL_MS = 10000;
// A server silent for this long died without saying goodbye.
const HEARTBEAT_EXPIRY_SECONDS = 90;
const RETAINED_WAIT_MS = 1000;
const RETRY_DELAY_MS = 30000;

// Names and rover IDs become MQTT topic levels, which allow few characters.
const slugify = (value) => String(value).replace(/[^a-zA-Z0-9_-]+/g, '_');

let config = { enabled: false };
let running = null;
let retryTimer = null;
let lastError = null;
// Start, stop, and removal run one at a time so an old session can never
// publish after its devices were removed.
let queue = Promise.resolve();

function createSession({ allowControl, deviceName }) {
  const node = `multirover_${slugify(deviceName).toLowerCase()}`;
  const base = `multirover/${node}`;
  const availabilityTopic = `${base}/availability`;
  const onlineTopic = `${base}/online`;
  const discoveryTopic = (objectId) => `homeassistant/device/${node}/${objectId}/config`;
  const stateTopic = (objectId) => `${base}/${objectId}/state`;

  // Devices Home Assistant already has, including rovers that are not
  // connected right now, mapped to their last discovery message.
  const known = new Map();
  const published = new Map();
  const unsubscribers = [];
  let active = true;
  let timer = null;
  let lastHeartbeat = 0;

  const send = (topic, payload, retain = true) => (
    connection.request({ type: 'call_service', domain: 'mqtt', service: 'publish', service_data: { topic, payload, retain } })
  );

  // An update can still be running when the session stops. It must not go on to
  // recreate devices that are being removed.
  async function publish(...args) {
    if (!active) throw new Error('Publishing stopped');
    await send(...args);
  }

  async function publishChanged(topic, payload) {
    if (published.get(topic) === payload) return;
    await publish(topic, payload);
    published.set(topic, payload);
  }

  async function subscribe(topic, callback) {
    unsubscribers.push(await connection.subscribe({ type: 'mqtt/subscribe', topic }, (message) => {
      if (active) callback(message);
    }));
  }

  function buildComponents(objectId, entities, availability) {
    return Object.fromEntries(Object.entries(entities).map(([key, { value, command, ...options }]) => [key, {
      ...options,
      unique_id: `${node}_${objectId}_${key}`,
      availability,
      availability_mode: 'all',
      ...(value ? { state_topic: stateTopic(objectId), value_template: `{{ value_json.${value} }}` } : {}),
      ...(command ? { command_topic: `${base}/${objectId}/set/${command}` } : {}),
    }]));
  }

  const buildDiscovery = (objectId, device, components) => ({
    device: { identifiers: [`${node}_${objectId}`], manufacturer: 'MultiRoombaRover', ...device },
    origin: { name: 'MultiRoombaRover' },
    components,
  });

  function buildServerDiscovery() {
    return buildDiscovery('server', { name: deviceName, model: 'Server' }, {
      // Availability cannot expire on its own, so this entity has none and
      // relies on the heartbeat to reveal a server that crashed.
      online: {
        platform: 'binary_sensor',
        name: 'Online',
        device_class: 'connectivity',
        unique_id: `${node}_server_online`,
        state_topic: onlineTopic,
        expire_after: HEARTBEAT_EXPIRY_SECONDS,
      },
      ...buildComponents('server', serverEntities(allowControl), [{ topic: availabilityTopic }]),
    });
  }

  function buildRoverDiscovery(objectId, name) {
    const server = { topic: availabilityTopic };
    const rover = { topic: stateTopic(objectId), value_template: "{{ 'online' if value_json.online == 'ON' else 'offline' }}" };
    return buildDiscovery(objectId, { name, model: 'Rover', via_device: `${node}_server` }, {
      ...buildComponents(objectId, {
        online: { platform: 'binary_sensor', name: 'Online', device_class: 'connectivity', value: 'online' },
      }, [server]),
      ...buildComponents(objectId, roverEntities(allowControl), [server, rover]),
    });
  }

  async function syncDiscovery(objectId, discovery) {
    const payload = JSON.stringify(discovery);
    const previous = known.get(objectId);
    if (previous === payload) return;
    const removed = Object.entries(previous ? JSON.parse(previous).components || {} : {})
      .filter(([key]) => !discovery.components[key]);
    if (removed.length) {
      // Home Assistant only deletes an entity after seeing it once with
      // nothing but its platform; leaving it out keeps it forever.
      const removal = Object.fromEntries(removed.map(([key, { platform }]) => [key, { platform }]));
      await publish(discoveryTopic(objectId), JSON.stringify({
        ...discovery, components: { ...discovery.components, ...removal },
      }));
    }
    await publish(discoveryTopic(objectId), payload);
    known.set(objectId, payload);
  }

  async function update() {
    const currentRovers = new Map(getRovers().map((rover) => [`rover_${slugify(rover.id)}`, rover]));
    await syncDiscovery('server', buildServerDiscovery());
    await publishChanged(stateTopic('server'), JSON.stringify(getServerState()));
    for (const [objectId, { name, state }] of currentRovers) {
      await syncDiscovery(objectId, buildRoverDiscovery(objectId, name));
      await publishChanged(stateTopic(objectId), JSON.stringify(state));
    }
    for (const objectId of known.keys()) {
      if (objectId === 'server' || currentRovers.has(objectId)) continue;
      // Every key is present so Home Assistant's templates have a value to read.
      await publishChanged(stateTopic(objectId), JSON.stringify({
        online: 'OFF', battery: 'None', charging: 'OFF', docked: 'OFF', needs_help: 'OFF', driver: 'None', locked: 'OFF',
      }));
    }
    await publishChanged(availabilityTopic, 'online');
    if (Date.now() - lastHeartbeat >= HEARTBEAT_INTERVAL_MS) {
      await publish(onlineTopic, 'ON', false);
      lastHeartbeat = Date.now();
    }
  }

  async function runUpdates() {
    try {
      await update();
      if (active) timer = setTimeout(runUpdates, UPDATE_INTERVAL_MS);
    } catch (err) {
      if (active) fail(err);
    }
  }

  function handleCommand({ topic, payload, retain }) {
    // A retained command is an old one being replayed, not a new request.
    if (retain) return;
    const [objectId, , command] = topic.slice(base.length + 1).split('/');
    const rover = getRovers().find(({ id }) => `rover_${slugify(id)}` === objectId);
    const handler = objectId === 'server' ? serverCommands[command] : rover && roverCommands[command];
    if (!handler) return;
    logger.info('Home Assistant command received', { device: objectId, command });
    Promise.resolve()
      .then(() => (rover ? handler(rover.id, payload) : handler(payload)))
      .catch((err) => logger.warn('Home Assistant command failed', { device: objectId, command, error: err.message }));
  }

  return {
    node,
    async start() {
      await subscribe(discoveryTopic('+'), ({ topic, payload }) => {
        const objectId = topic.split('/')[3];
        // An empty message means the device was deleted in Home Assistant.
        if (!payload) known.delete(objectId);
        else if (!known.has(objectId)) known.set(objectId, payload);
      });
      await new Promise((resolve) => { setTimeout(resolve, RETAINED_WAIT_MS); });
      if (allowControl) await subscribe(`${base}/+/set/+`, handleCommand);
      if (active) await update();
      if (active) timer = setTimeout(runUpdates, UPDATE_INTERVAL_MS);
    },
    stop() {
      active = false;
      clearTimeout(timer);
      unsubscribers.forEach((unsubscribe) => unsubscribe());
    },
    async removeDevices() {
      for (const objectId of Array.from(known.keys())) {
        await send(discoveryTopic(objectId), '');
        await send(stateTopic(objectId), '');
      }
      await send(availabilityTopic, '');
    },
    announceOffline() {
      send(availabilityTopic, 'offline').catch(() => {});
      send(onlineTopic, 'OFF', false).catch(() => {});
    },
  };
}

function fail(err) {
  lastError = err.message;
  logger.warn('Publishing to Home Assistant failed', lastError);
  running?.stop();
  running = null;
  // MQTT can still be loading right after Home Assistant starts.
  clearTimeout(retryTimer);
  if (connection.isConnected()) retryTimer = setTimeout(restart, RETRY_DELAY_MS);
}

function restart({ removeDevices = false } = {}) {
  queue = queue.then(async () => {
    clearTimeout(retryTimer);
    const previous = running;
    running = null;
    previous?.stop();
    if (previous && removeDevices) {
      await previous.removeDevices().catch((err) => {
        logger.warn('Failed to remove devices from Home Assistant', err.message);
      });
    }
    lastError = null;
    if (!config.enabled || !connection.isConnected()) return;
    running = createSession(config);
    try {
      await running.start();
    } catch (err) {
      fail(err);
    }
  });
  return queue;
}

function applyConfig(haConfig) {
  const previous = config;
  // Turning off the whole integration closes the connection, so its devices
  // stay in Home Assistant as unavailable until it is turned on again.
  config = haConfig.publishedEntities;
  if (JSON.stringify(previous) === JSON.stringify(config)) return;
  const moved = previous.deviceName !== config.deviceName;
  restart({ removeDevices: !config.enabled || moved });
}

function getStatus() {
  return { enabled: config.enabled, active: Boolean(running) && !lastError, error: lastError };
}

homeAssistantEvents.on('status', () => restart());
registerConfigurationHandler('homeAssistant', applyConfig);
applyConfig(loadConfig().homeAssistant);

// Other services end the process after their own cleanup; this only has to
// hand the goodbye to the open socket before that happens.
const announceOffline = () => running?.announceOffline();
process.once('SIGINT', announceOffline);
process.once('SIGTERM', announceOffline);

module.exports = { getStatus };
