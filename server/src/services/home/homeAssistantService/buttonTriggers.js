// Home Assistant Button Triggers
// Purpose: Watches the configured entities and publishes a button event when one of them changes.
const { getMode } = require('../../access/modeManager');
const { publishEvent } = require('../../core/eventBus');
const { triggerConfig, triggerRuntime, HA_BUTTON_EVENT_TYPE } = require('./state');
const { normalizeTriggerEntry } = require('./entityHelpers');

function newTriggerState() {
  return { lastFiredAt: 0, lastState: null, lastChanged: null };
}

function loadTriggerConfig(haConfig, logger) {
  triggerConfig.length = 0;
  const list = Array.isArray(haConfig?.buttons) ? haConfig.buttons : [];
  list.forEach((entry, index) => {
    const normalized = normalizeTriggerEntry(entry, index);
    if (!normalized) return;
    triggerConfig.push(normalized);
    if (!triggerRuntime.has(normalized.runtimeKey)) {
      triggerRuntime.set(normalized.runtimeKey, newTriggerState());
    }
  });
  logger.info('Loaded Home Assistant buttons', { count: triggerConfig.length });
}

function dispatchButtonAction(trigger, runtimeState, payload, logger) {
  const now = Date.now();
  const mode = String(getMode() || '').toLowerCase();
  if (trigger.allowedModes?.length && !trigger.allowedModes.includes(mode)) return;
  if (trigger.cooldownMs > 0 && now - runtimeState.lastFiredAt < trigger.cooldownMs) return;
  runtimeState.lastFiredAt = now;
  const basePayload = {
    buttonId: trigger.action,
    action: trigger.action,
    firedAt: now,
    ...payload,
    ...(trigger.payload || {}),
  };
  logger.info('Home Assistant button action fired', {
    action: trigger.action,
    source: 'entity',
    entityId: payload.entityId,
  });
  publishEvent({ source: 'homeAssistant', type: HA_BUTTON_EVENT_TYPE, payload: basePayload });
}

function evaluateTriggers(snapshot, logger) {
  triggerConfig.forEach((trigger) => {
    const runtimeState = triggerRuntime.get(trigger.runtimeKey);
    const raw = snapshot?.[trigger.entityId] || null;
    const state = raw?.state ?? null;
    const lastChanged = raw?.last_changed ?? null;
    const changed = runtimeState.lastState !== state || runtimeState.lastChanged !== lastChanged;
    runtimeState.lastState = state;
    runtimeState.lastChanged = lastChanged;
    if (!raw || !changed) return;
    if (trigger.stateEquals != null && String(trigger.stateEquals) !== String(state)) return;
    dispatchButtonAction(trigger, runtimeState, {
      entityId: trigger.entityId,
      state,
      attributes: raw.attributes || {},
      lastChanged,
      lastUpdated: raw.last_updated || null,
    }, logger);
  });
}

module.exports = { loadTriggerConfig, evaluateTriggers };
