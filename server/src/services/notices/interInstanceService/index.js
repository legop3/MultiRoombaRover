// Inter Instance Service
// Purpose: Publishes this server's public instance profile and polls public profiles from peer servers.
// Scope: Owns only the inter-instance directory/API contract; local control, auth, and rover state stay in their existing services.
const EventEmitter = require('events');
const logger = require('../../../globals/logger').child('interInstanceService');
const { registerConfigurationHandler } = require('../../../configuration');
const { setConfig, isEnabled, pollIntervalMs, publicProfile } = require('./profile');
const {
  fetchRemoteInstances,
  replaceRemoteInstances,
  listRemoteInstances,
  clearRemoteInstances,
} = require('./remoteInstances');

const interInstanceEvents = new EventEmitter();

let pollGeneration = 0;
let pollingGeneration = null;
let pollTimer = null;

async function pollNow(expectedGeneration = pollGeneration) {
  if (!isEnabled() || expectedGeneration !== pollGeneration || pollingGeneration === expectedGeneration) return;
  pollingGeneration = expectedGeneration;
  try {
    const nextEntries = await fetchRemoteInstances();
    // Ignore responses from the previous directory/profile after a live edit;
    // otherwise a slow retired request could repopulate peers after disable or
    // overwrite results produced by the newly configured directory.
    if (!isEnabled() || expectedGeneration !== pollGeneration) return;
    replaceRemoteInstances(nextEntries);
    interInstanceEvents.emit('change');
  } catch (err) {
    logger.warn('Inter-instance poll failed', { error: err.message });
  } finally {
    if (pollingGeneration === expectedGeneration) pollingGeneration = null;
  }
}

function startPolling() {
  pollGeneration += 1;
  const expectedGeneration = pollGeneration;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (!isEnabled()) {
    clearRemoteInstances();
    interInstanceEvents.emit('change');
    return;
  }
  pollNow(expectedGeneration);
  pollTimer = setInterval(() => pollNow(expectedGeneration), pollIntervalMs());
  pollTimer.unref?.();
}

function getState() {
  return {
    enabled: isEnabled(),
    profile: publicProfile(),
    instances: listRemoteInstances(),
  };
}

startPolling();

registerConfigurationHandler('interInstance', (nextConfig = {}) => {
  // Rebuilding the interval applies the new cadence immediately and clears
  // stale peers when disabled.
  setConfig(nextConfig);
  startPolling();
});

registerConfigurationHandler('publicUrl', () => {
  /*
    The canonical URL participates in self-filtering as well as the published
    profile. Start a fresh generation immediately so results from an in-flight
    poll using the former identity cannot be committed afterward.
  */
  startPolling();
});

module.exports = {
  getState,
  interInstanceEvents,
};
