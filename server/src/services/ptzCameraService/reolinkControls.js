// Spotlight and infrared controls, which this camera only exposes through Reolink's own HTTP API.
const { getErrorMessage } = require('./errors');

const SPOTLIGHT_VERIFY_DELAY_MS = 1200;

function spotlightCameraStateForLogicalOn(logicalOn) {
  return Boolean(logicalOn) ? 1 : 0;
}

function normalizeSpotlightState(light) {
  if (!light || typeof light !== 'object') return light || null;
  return { ...light, on: isSpotlightOn(light) };
}

function isSpotlightOn(light = {}) {
  const raw = light?.state;
  let rawOn = false;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    rawOn = !['', '0', 'off', 'false'].includes(normalized);
  } else {
    rawOn = Boolean(Number(raw));
  }
  return rawOn;
}

function normalizeSpotlightPayloadState(rawState) {
  /*
    Socket payloads can arrive as booleans, numbers, or strings depending on
    which control path produced them. Boolean("0") is true in JavaScript, so do
    an explicit conversion here before building the Reolink payload.
  */
  if (typeof rawState === 'string') {
    const normalized = rawState.trim().toLowerCase();
    if (['1', 'on', 'true', 'yes'].includes(normalized)) return true;
    if (['0', 'off', 'false', 'no'].includes(normalized)) return false;
  }
  return Boolean(Number(rawState));
}

function normalizeIrState(rawState) {
  /*
    Reolink accepts exactly Auto, On, and Off for this camera's IR LED control.
    Normalize UI payloads at the server boundary so keyboard, mobile, and any
    future direct socket callers all hit the same camera API contract.
  */
  const normalized = String(rawState || '').trim().toLowerCase();
  if (normalized === 'on' || normalized === '1' || normalized === 'true') return 'On';
  if (normalized === 'off' || normalized === '0' || normalized === 'false') return 'Off';
  return 'Auto';
}

function createReolinkControls({ camera, cameraConfig, initialize }) {
  const { state, logger, emitChange } = camera;
  let reolinkModulePromise = null;
  let spotlightVerifyTimer = null;
  let vendorStatePromise = Promise.resolve();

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

  async function refreshVendorState() {
    if (!camera.isEnabled()) return;
    /*
      Read these sequentially so the camera sees one fresh-session API request at
      a time. Parallel reads are not useful here, and avoiding overlap keeps the
      vendor API behavior easier to reason about when it is already acting flaky.
    */
    const white = await callReolinkApi('GetWhiteLed', { channel: 0 });
    const ir = await callReolinkApi('GetIrLights', { channel: 0 });
    state.light = normalizeSpotlightState(white?.WhiteLed || white || null);
    state.ir = ir?.IrLights || ir || null;
  }

  async function refreshSpotlightState() {
    const white = await callReolinkApi('GetWhiteLed', { channel: 0 });
    state.light = normalizeSpotlightState(white?.WhiteLed || white || null);
    emitChange('light');
    return state.light;
  }

  function scheduleSpotlightVerification() {
    /*
      This camera acknowledges SetWhiteLed before GetWhiteLed catches up. A read
      immediately after a successful write returns the old value for roughly one
      second, which made the UI appear inverted or flaky. Replace any pending
      verification with one delayed read so rapid toggles settle on the newest
      requested state instead of racing stale camera state back into the session.
    */
    if (spotlightVerifyTimer) {
      clearTimeout(spotlightVerifyTimer);
      spotlightVerifyTimer = null;
    }
    spotlightVerifyTimer = setTimeout(() => {
      spotlightVerifyTimer = null;
      serializeVendorState(() => refreshSpotlightState()).catch((err) => {
        logger.warn('spotlight verification failed', { error: err.message });
      });
    }, SPOTLIGHT_VERIFY_DELAY_MS);
  }

  function serializeVendorState(operation) {
    /*
      The Reolink HTTP API can return stale light state when reads and writes are
      overlapped. Keep spotlight/IR changes in one narrow queue so a button mash
      becomes ordered camera operations instead of competing Get/Set requests.
    */
    vendorStatePromise = vendorStatePromise
      .catch(() => {})
      .then(() => {
        camera.assertActive();
        return operation();
      });
    return vendorStatePromise;
  }

  async function setSpotlight(payload = {}, authorize = () => {}) {
    return serializeVendorState(async () => {
      let current = state.light ? normalizeSpotlightState(state.light) : null;
      if (payload.state === undefined && !current) {
        /*
          Toggle requests need a base state. Normal button paths send an explicit
          state, so this read only happens for rare generic toggle callers or
          startup races before the initial vendor state has arrived.
        */
        current = await refreshSpotlightState();
      }
      const logicalOn = payload.state === undefined
        ? !isSpotlightOn(current || {})
        : normalizeSpotlightPayloadState(payload.state);
      const cameraState = spotlightCameraStateForLogicalOn(logicalOn);
      const cameraPayload = {
        channel: 0,
        state: cameraState,
      };
      const next = {
        ...(current || {}),
        ...cameraPayload,
        on: logicalOn,
      };
      if (Number.isFinite(Number(payload.bright))) {
        const bright = Math.max(0, Math.min(100, Number(payload.bright)));
        cameraPayload.bright = bright;
        next.bright = bright;
      }
      /*
        Send the explicit requested state through a fresh API session before
        changing public state. If the camera/API rejects the command, the UI should
        not be left showing an optimistic state that never reached the device.
      */
      await callReolinkApi('SetWhiteLed', { WhiteLed: cameraPayload }, authorize);
      state.light = next;
      emitChange('light');
      scheduleSpotlightVerification();
      return state.light;
    });
  }

  async function setIr(payload = {}, authorize = () => {}) {
    return serializeVendorState(async () => {
      const nextState = normalizeIrState(payload.state);
      /*
        The camera requires channel inside IrLights. Without it, SetIrLights
        returns param error (-4), while the optimistic local state makes the UI
        look like the command worked. Keep the optimistic state, but send the
        minimal payload the camera actually accepts.
      */
      const next = { ...(state.ir || {}), channel: 0, state: nextState };
      /*
        As with spotlight, update session state after the fresh-session command
        succeeds so a rejected Reolink request does not make the UI claim the IR
        mode changed when the camera never accepted it.
      */
      await callReolinkApi('SetIrLights', { IrLights: { channel: 0, state: nextState } }, authorize);
      state.ir = next;
      emitChange('ir');
      await refreshVendorState();
      return state.ir;
    });
  }

  async function disableEmittersForIdle() {
    /*
      Idle cleanup is a server-owned safety action, not a user control action, so
      it intentionally does not go through requireOperator(). If nobody is using
      the camera, the system still needs a way to leave every camera-side emitter
      in a known off state.
    */
    if (!camera.isEnabled()) {
      return { action: 'disablePtzEmitters', skipped: true, reason: 'ptzDisabled' };
    }

    await initialize();
    if (!state.initialized) {
      return {
        action: 'disablePtzEmitters',
        success: false,
        error: state.error || 'PTZ camera is not ready',
      };
    }

    return serializeVendorState(async () => {
      const lightPayload = { channel: 0, state: spotlightCameraStateForLogicalOn(false) };
      const irPayload = { channel: 0, state: normalizeIrState('off') };

      /*
        Publish the idle policy immediately, then read back the camera state
        after both writes. Failures remain visible to the idle service.
      */
      state.light = normalizeSpotlightState({
        ...(state.light || {}),
        ...lightPayload,
        on: false,
      });
      state.ir = {
        ...(state.ir || {}),
        ...irPayload,
      };
      emitChange('idle-emitters-off-pending');

      await callReolinkApi('SetWhiteLed', { WhiteLed: lightPayload });
      await callReolinkApi('SetIrLights', { IrLights: irPayload });

      /*
        Read back once after the writes so stale optimistic state does not linger
        forever. The existing spotlight button path delays verification because it
        is user-facing and frequently toggled; idle fires rarely, so one ordered
        refresh keeps the final state simple.
      */
      await refreshVendorState();

      emitChange('idle-emitters-off');
      return {
        action: 'disablePtzEmitters',
        success: true,
        failures: [],
      };
    });
  }

  return {
    setSpotlight,
    setIr,
    disableEmittersForIdle,
    refresh: () => serializeVendorState(refreshVendorState),
    dispose: () => clearTimeout(spotlightVerifyTimer),
  };
}

module.exports = { createReolinkControls };
