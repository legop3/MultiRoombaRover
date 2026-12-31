// Spotlight and infrared controls, which this camera only exposes through Reolink's own HTTP API.
const { createReolinkClient } = require('./reolinkClient');
const {
  spotlightCameraStateForLogicalOn,
  normalizeSpotlightState,
  isSpotlightOn,
  normalizeSpotlightPayloadState,
  normalizeIrState,
} = require('./emitterStates');

const SPOTLIGHT_VERIFY_DELAY_MS = 1200;

function createReolinkControls({ camera, cameraConfig, initialize }) {
  const { state, logger, emitChange } = camera;
  const { callReolinkApi } = createReolinkClient({ camera, cameraConfig });
  let spotlightVerifyTimer = null;
  let vendorStatePromise = Promise.resolve();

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
