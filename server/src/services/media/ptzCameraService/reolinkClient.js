// Sends single commands to the camera's own HTTP API, each in a fresh login session.
const { getErrorMessage } = require('./errors');

function createReolinkClient({ camera, cameraConfig }) {
  const { state, logger, emitChange } = camera;
  let reolinkModulePromise = null;

  function updateReolinkApiState(patch = {}, reason = 'reolink-api') {
    state.reolinkApi = {
      ...(state.reolinkApi || {}),
      ...patch,
    };
    emitChange(reason);
  }

  async function closeReolinkClient(client, reason = 'reset') {
    /*
      Each Reolink operation owns a short-lived long-mode session. close() logs
      out and frees any SDK resources; cleanup failures are logged at debug level
      because the command result has already been determined by the time finally
      cleanup runs.
    */
    if (!client || typeof client.close !== 'function') return;
    try {
      await client.close();
    } catch (err) {
      logger.debug?.('Reolink client close failed', { reason, error: getErrorMessage(err) });
    }
  }

  async function createReolinkClientSession() {
    /*
      reolink-nvr-api is published as an ESM-only package. This server is still
      CommonJS, so a top-level require() fails before the service can even start.
      Dynamic import keeps the server bootable while still creating a fresh camera
      API client for every command. Avoiding a cached long-lived client keeps one
      wedged Reolink session from poisoning later light/IR commands.
    */
    if (!reolinkModulePromise) {
      reolinkModulePromise = import('reolink-nvr-api');
    }
    const { ReolinkClient } = await reolinkModulePromise;
    camera.assertActive();
    const client = new ReolinkClient({
      host: cameraConfig.host,
      username: cameraConfig.username,
      password: cameraConfig.password,
      mode: 'long',
      insecure: true,
      timeout: 10000,
    });
    await client.login();
    updateReolinkApiState({
      connected: true,
      connecting: false,
      lastError: null,
      lastConnectedAt: Date.now(),
      lastEvent: 'connected',
    }, 'reolink-api-connected');
    return client;
  }

  async function callReolinkApi(command, payload = {}, authorize = () => {}) {
    /*
      Commands should not depend on the previous command's session or observed
      state. Open a fresh Reolink session, send exactly the requested API command,
      and close it. If the camera rejects or ignores the command, the failure is
      allowed to surface to the caller instead of being hidden behind retries that
      can make the UI look successful while the physical emitter never changed.
    */
    if (!camera.isEnabled()) throw new Error('PTZ camera disabled');
    updateReolinkApiState({
      connected: false,
      connecting: true,
      lastEvent: 'connecting',
    }, 'reolink-api-connecting');
    let client = null;
    try {
      authorize();
      client = await createReolinkClientSession();
      camera.assertActive();
      authorize();
      const result = await client.api(command, payload);
      camera.assertActive();
      updateReolinkApiState({
        connected: false,
        connecting: false,
        lastError: null,
        lastConnectedAt: Date.now(),
        lastEvent: 'api-ok-closed',
      }, 'reolink-api-ok');
      return result;
    } catch (err) {
      const message = getErrorMessage(err);
      updateReolinkApiState({
        connected: false,
        connecting: false,
        lastError: message,
        lastEvent: 'api-error',
      }, 'reolink-api-error');
      logger.warn('Reolink API command failed', { command, error: message });
      throw err;
    } finally {
      await closeReolinkClient(client, `api:${command}`);
    }
  }

  return { callReolinkApi };
}

module.exports = { createReolinkClient };
