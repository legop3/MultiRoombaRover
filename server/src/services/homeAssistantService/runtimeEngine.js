// Home Assistant Runtime Engine
// Purpose: Tracks the configured room lights and switches and carries out every change to them, including the room-light lock.
const {
  events,
  entityConfig,
  entityState,
  DEFAULT_WHITE_KELVIN,
  runtime,
} = require('./state');
const { normalizeConfigEntry, buildState } = require('./entityHelpers');
const { loadTriggerConfig, evaluateTriggers } = require('./buttonTriggers');
const { splitResults } = require('./bulkResults');
const { createDisco } = require('./disco');
const { normalizeRgbColor, createBrightRandomRgbColor } = require('./lightColors');

function arrayValuesEqual(left, right) {
  if (left === right) return true;
  if (!Array.isArray(left) || !Array.isArray(right)) return false;
  if (left.length !== right.length) return false;
  return left.every((value, index) => String(value) === String(right[index]));
}

function entityStateChanged(prev, next) {
  if (!prev) return true;

  // Home Assistant color changes often update attributes and last_updated
  // without changing the entity's on/off state or last_changed timestamp. The
  // web UI depends on those attribute updates for lamp tile colors, so the HA
  // runtime must treat them as real sync-worthy changes.
  return (
    prev.state !== next.state ||
    prev.available !== next.available ||
    prev.lastChanged !== next.lastChanged ||
    prev.lastUpdated !== next.lastUpdated ||
    prev.colorMode !== next.colorMode ||
    prev.colorHex !== next.colorHex ||
    prev.supportsColor !== next.supportsColor ||
    !arrayValuesEqual(prev.supportedColorModes, next.supportedColorModes) ||
    !arrayValuesEqual(prev.rgbColor, next.rgbColor) ||
    !arrayValuesEqual(prev.hsColor, next.hsColor)
  );
}

function createRuntimeEngine(deps) {
  const { logger, enabled, haConfig, callHomeAssistantService } = deps;
  const { startDisco, stopDisco, setDiscoEnding } = createDisco({
    logger,
    assertReady,
    getColorLightIds,
    getControllableEntityIds,
    setEntityState,
    turnOnLightAtFullBrightness,
  });

  async function turnOnLightAtFullBrightness(entityId, serviceData = {}) {
    /*
      Every server-owned interaction that turns on or changes a light must
      also restore it to full brightness. Home Assistant remembers a bulb's
      previous brightness, so sending only a color or color temperature can
      otherwise make a light appear unexpectedly dim even though this service
      requested an on-state.

      Keeping this rule in one helper makes it apply consistently to ordinary
      on commands, RGB changes, white-temperature changes, bulk operations,
      random scenes, and lock-on behavior. brightness_pct is deliberately
      written after the caller's service data so future call sites cannot
      accidentally override the service-wide 100 percent requirement.
    */
    await callHomeAssistantService('light', 'turn_on', {
      entity_id: entityId,
      ...serviceData,
      brightness_pct: 100,
    });
  }

  function assertReady() {
    if (!enabled) throw new Error('Home Assistant not configured');
    if (!runtime.connection) throw new Error('Home Assistant not connected');
  }

  function assertLight(entityId) {
    if (entityConfig.get(entityId)?.type !== 'light') throw new Error('Home Assistant light required');
  }

  function emitUpdate(getState) {
    events.emit('update', getState());
  }

  function emitStatus(getState) {
    events.emit('status', getState());
  }

  function loadEntityConfig() {
    entityConfig.clear();
    const list = Array.isArray(haConfig?.entities) ? haConfig.entities : [];
    list.forEach((entry) => {
      const normalized = normalizeConfigEntry(entry);
      if (normalized) {
        entityConfig.set(normalized.id, normalized);
        if (!entityState.has(normalized.id)) {
          entityState.set(normalized.id, buildState(normalized, null));
        }
      }
    });
    logger.info('Loaded Home Assistant entities', {
      count: entityConfig.size,
      entities: Array.from(entityConfig.values()).map((entry) => ({
        id: entry.id,
        type: entry.type,
        domain: entry.domain,
      })),
    });
  }

  function getControllableEntityIds() {
    return Array.from(entityConfig.values()).map((meta) => String(meta.id));
  }

  async function setEntityState(entityId, desiredState, options = {}) {
    assertReady();
    const meta = entityConfig.get(entityId);
    if (!meta) throw new Error('Unknown Home Assistant entity');

    const nextState = desiredState === 'on' ? 'on' : 'off';
    const domain = String(meta.domain || (meta.type === 'light' ? 'light' : 'switch')).toLowerCase();
    const service = nextState === 'on' ? 'turn_on' : 'turn_off';
    const source = String(options?.source || 'unknown');
    if (domain === 'light' && service === 'turn_on') {
      await turnOnLightAtFullBrightness(entityId);
    } else {
      // Off commands and non-light domains do not accept a meaningful light
      // brightness value, so their existing Home Assistant payload stays
      // intentionally unchanged.
      await callHomeAssistantService(domain, service, { entity_id: entityId });
    }
    logger.info('Issued Home Assistant command', { entityId, domain, service, source });
  }

  // Each entity is settled independently because one flaky bulb should not
  // prevent the rest of the room from changing.
  async function updateAllEntities(label, desiredState, source, update) {
    const ids = getControllableEntityIds();
    logger.info(`Issuing Home Assistant ${label}`, { desiredState, source, total: ids.length });
    const results = await Promise.allSettled(ids.map(update));
    const { succeeded, failures } = splitResults(results, ids);
    if (failures.length) {
      logger.warn(`Home Assistant ${label} failed for some entities`, {
        desiredState,
        total: ids.length,
        failed: failures.length,
        failures,
      });
    }
    return { desiredState, source, total: ids.length, succeeded, failures };
  }

  async function setAllControllableEntitiesState(desiredState, options = {}) {
    const source = String(options?.source || 'unknown');
    const nextState = desiredState === 'on' ? 'on' : 'off';
    setDiscoEnding(nextState);
    return updateAllEntities('bulk state update', nextState, source,
      (id) => setEntityState(id, nextState, { source: `${source}:bulk` }));
  }

  async function setRandomColorScene(options = {}) {
    const source = String(options?.source || 'homeAssistant:setRandomColorScene');
    const entities = Array.from(entityConfig.values()).map((meta) => ({
      meta,
      state: entityState.get(meta.id) || buildState(meta, null),
    }));

    // RGB capability comes from Home Assistant's live supported_color_modes
    // snapshot. This avoids a second operator-maintained list and makes newly
    // replaced bulbs automatically participate once Home Assistant reports
    // their capabilities. Everything else is turned off, including switches
    // and white-only lights, exactly matching the scene's requested boundary.
    const operations = entities.map(({ meta, state }) => {
      if (state.supportsColor) {
        return setLightColor(meta.id, createBrightRandomRgbColor());
      }
      return setEntityState(meta.id, 'off', { source: `${source}:non-rgb-off` });
    });
    const results = await Promise.allSettled(operations);
    const { succeeded, failures } = splitResults(results, entities.map(({ meta }) => meta.id));

    if (failures.length) {
      logger.warn('Some Home Assistant random color scene updates failed', {
        total: entities.length,
        failed: failures.length,
        failures,
      });
    }

    return {
      source,
      total: entities.length,
      colorLights: entities.filter(({ state }) => state.supportsColor).length,
      nonColorEntities: entities.filter(({ state }) => !state.supportsColor).length,
      succeeded,
      failures,
    };
  }

  function getColorLightIds() {
    return getControllableEntityIds().filter((id) => entityState.get(id)?.supportsColor);
  }

  async function setEntityLockedOnWhite(entityId, options = {}) {
    const meta = entityConfig.get(entityId);
    const source = String(options?.source || 'homeAssistant:setEntityLockedOnWhite');

    // Lock-on is meant to make the real room visibly lit, so outlet-backed lamps
    // still only need a plain turn_on command. Home Assistant exposes those as
    // switch entities even though the user-facing object is a lamp.
    if (!meta || meta.type !== 'light') {
      return setEntityState(entityId, 'on', { source: `${source}:switch-on` });
    }

    try {
      // Color-capable lights should be forced to white during the lock so the
      // privacy/safety state is visually predictable instead of preserving the
      // previous red/blue/etc. color. The white command also turns the light on.
      await setLightWhite(entityId, haConfig?.whiteKelvin);
      return { entityId, mode: 'white' };
    } catch (err) {
      // Some Home Assistant light integrations report themselves as lights but
      // reject color temperature. Falling back to a plain turn_on preserves the
      // most important part of the lock behavior: every lamp is still on.
      logger.warn('Home Assistant lock white command failed; falling back to plain on', {
        entityId,
        error: err.message,
        source,
      });
      await setEntityState(entityId, 'on', { source: `${source}:white-fallback-on` });
      return { entityId, mode: 'fallback-on', whiteError: err.message };
    }
  }

  async function setAllControllableEntitiesLockedOnWhite(options = {}) {
    const source = String(options?.source || 'homeAssistant:setAllControllableEntitiesLockedOnWhite');
    return updateAllEntities('lock-on-white update', 'on', source,
      (id) => setEntityLockedOnWhite(id, { source: `${source}:bulk` }));
  }

  function getLightPolicyState() {
    return {
      locked: runtime.lightsLockState != null,
      lockState: runtime.lightsLockState,
      lockedOn: runtime.lightsLockState === 'on',
    };
  }

  function getState() {
    const entities = Array.from(entityConfig.values()).map((meta) => entityState.get(meta.id) || buildState(meta, null));
    return {
      enabled,
      connected: runtime.connected,
      entities,
      lightPolicy: getLightPolicyState(),
    };
  }

  function handleEntitySnapshot(snapshot = {}) {
    runtime.latestEntitySnapshot = snapshot || {};
    events.emit('snapshot', runtime.latestEntitySnapshot);
    let changed = false;
    entityConfig.forEach((meta, id) => {
      const raw = snapshot[id];
      const next = buildState(meta, raw);
      const prev = entityState.get(id);
      if (entityStateChanged(prev, next)) {
        entityState.set(id, next);
        changed = true;
      }
    });
    if (changed) emitUpdate(getState);
    evaluateTriggers(snapshot, logger);
  }

  async function toggleEntity(entityId, options = {}) {
    const current = entityState.get(entityId);
    const nextState = current?.state === 'on' ? 'off' : 'on';
    const source = String(options?.source || 'homeAssistant:toggleEntity');
    return setEntityState(entityId, nextState, { source });
  }

  async function setLightColor(entityId, color) {
    assertReady();
    assertLight(entityId);

    const normalized = normalizeRgbColor(color);
    await turnOnLightAtFullBrightness(entityId, { rgb_color: normalized });
    logger.info('Issued Home Assistant color command', { entityId, rgbColor: normalized });
  }

  async function setLightWhite(entityId, kelvin = DEFAULT_WHITE_KELVIN) {
    assertReady();
    assertLight(entityId);

    const nextKelvin = Number(kelvin);
    const normalizedKelvin = Number.isFinite(nextKelvin)
      ? Math.max(2000, Math.min(6500, Math.round(nextKelvin)))
      : DEFAULT_WHITE_KELVIN;
    await turnOnLightAtFullBrightness(entityId, { color_temp_kelvin: normalizedKelvin });
    logger.info('Issued Home Assistant white command', { entityId, colorTempKelvin: normalizedKelvin });
  }

  function isLightControlLocked() {
    return runtime.lightsLockState != null;
  }

  async function setLightsLockedOn(nextValue, options = {}) {
    const next = Boolean(nextValue);
    const targetState = options?.targetState === 'off' ? 'off' : 'on';
    const nextLockState = next ? targetState : null;
    const changed = runtime.lightsLockState !== nextLockState;
    runtime.lightsLockState = nextLockState;
    if (nextLockState != null) stopDisco();

    if (runtime.lightsLockState != null) {
      if (changed && enabled) {
        const source = String(options?.source || 'homeAssistant:setLightsLockedOn');
        /*
          A room-light lock is a policy boundary, not an ongoing reconciliation
          loop. Entering locked-on or locked-off sets every configured room
          control to the preferred state once so the room starts from the
          requested condition. After that first transition, the server leaves
          Home Assistant alone so out-of-band controls such as wall switches,
          Home Assistant dashboards, or vendor apps can still adjust individual
          lights without being periodically overwritten.
        */
        if (runtime.lightsLockState === 'on') {
          // The lock-on path is intentionally stronger than a normal bulk
          // turn_on. It makes actual light entities white while still turning
          // outlet-backed lamp switches on, matching the user's "light lock"
          // mental model for the room.
          await setAllControllableEntitiesLockedOnWhite({ source });
        } else {
          await setAllControllableEntitiesState(runtime.lightsLockState, {
            source,
          });
        }
      }
    }

    if (changed) {
      logger.info('Room lights lock state changed', {
        locked: runtime.lightsLockState != null,
        lockState: runtime.lightsLockState,
        source: options.source || 'unknown',
      });
    }
    emitUpdate(getState);
    return runtime.lightsLockState === 'on';
  }

  async function toggleLightsLockedOn(options = {}) {
    return setLightsLockedOn(runtime.lightsLockState == null, options);
  }

  function getRawEntitySnapshot(entityId) {
    if (!entityId) return null;
    return runtime.latestEntitySnapshot?.[String(entityId)] || null;
  }

  return {
    loadEntityConfig,
    loadTriggerConfig: () => loadTriggerConfig(haConfig, logger),
    handleEntitySnapshot,
    emitStatus,
    getState,
    getLightPolicyState,
    isLightControlLocked,
    getRawEntitySnapshot,
    getControllableEntityIds,
    toggleEntity,
    setEntityState,
    setLightColor,
    setLightWhite,
    setAllControllableEntitiesState,
    setRandomColorScene,
    startDisco,
    stopDisco,
    setAllControllableEntitiesLockedOnWhite,
    setLightsLockedOn,
    toggleLightsLockedOn,
  };
}

module.exports = {
  createRuntimeEngine,
};
