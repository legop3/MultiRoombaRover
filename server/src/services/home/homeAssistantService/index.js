// Home Assistant Service
// Purpose: Composes the shared connection, entity feed, room lights, and button triggers.
// Scope: Applies configuration changes in place; only connection settings cause a reconnect.
const logger = require('../../../globals/logger').child('homeAssistantService');
const { loadConfig, registerConfigurationHandler } = require('../../../configuration');
const { events, runtime } = require('./state');
const { createHomeAssistantConnection } = require('./connection');
const { createEntityFeed } = require('./entityFeed');
const { createButtonTriggers } = require('./buttonTriggers');
const { createRuntimeEngine } = require('./runtimeEngine');
const { listButtonDevices } = require('./deviceTriggers');
const { registerHomeAssistantHooks } = require('./hooks');

const connection = createHomeAssistantConnection({
  logger,
  onConnected() {
    runtime.connected = true;
    engine.emitStatus();
    feed.start();
    buttons.start();
  },
  onDisconnected() {
    runtime.connected = false;
    feed.stop();
    buttons.stop();
    engine.stopDisco();
    engine.emitStatus();
  },
});

async function callHomeAssistantService(domain, service, serviceData = {}) {
  logger.info('Home Assistant outbound service call', { domain, service, serviceData });
  await connection.callService(domain, service, serviceData);
}

const engine = createRuntimeEngine({ logger, callHomeAssistantService });
const buttons = createButtonTriggers({ logger, connection });
const feed = createEntityFeed({
  logger,
  connection,
  onSnapshot(snapshot) {
    engine.handleEntitySnapshot(snapshot);
    buttons.handleSnapshot(snapshot);
  },
});

function applyConfig(haConfig = {}) {
  runtime.enabled = Boolean(haConfig.enabled);
  engine.loadEntityConfig(haConfig.entities);
  buttons.configure(haConfig.buttons);
  feed.watch('roomLights', engine.getControllableEntityIds());
  feed.watch('buttons', buttons.getEntityIds());
  connection.configure(haConfig);
}

applyConfig(loadConfig().homeAssistant);
registerConfigurationHandler('homeAssistant', applyConfig);
registerHomeAssistantHooks({ logger, ...engine });

module.exports = {
  ...engine,
  get enabled() {
    return runtime.enabled;
  },
  isConnected: connection.isConnected,
  getConnectionError: connection.getError,
  getButtonErrors: buttons.getErrors,
  listButtonDevices: () => listButtonDevices(connection),
  callHomeAssistantService,
  // For the administration page and entity publisher, which speak to Home
  // Assistant directly instead of controlling a configured device.
  homeAssistantConnection: connection,
  // Features must name the entities they read; nothing else is delivered.
  watchEntities: feed.watch,
  homeAssistantEvents: events,
};
