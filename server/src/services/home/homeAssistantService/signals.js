// Home Assistant Button Signals
// Purpose: Defines the ways a physical button press can arrive through Home Assistant.
// Scope: Shared by the saved button mappings and the button finder, so both recognize the same presses.

/*
  A saved signal is a JSON array, so topics and values may contain any character:
    ["mqtt", topic, field, value]   field is empty when the message is not JSON
    ["entity", entityId, value]     value is empty when any change is a press
    ["device", deviceId, domain, type, subtype]
*/
const encodeSignal = (...parts) => JSON.stringify(parts);

const SIGNAL_LENGTHS = { mqtt: 4, entity: 3, device: 5 };

function decodeSignal(signal) {
  let parts;
  try {
    parts = JSON.parse(signal);
  } catch {
    parts = null;
  }
  if (!Array.isArray(parts) || SIGNAL_LENGTHS[parts[0]] !== parts.length) throw new Error('No button selected');
  return parts;
}

// The state of these entities is the time of their last press, and "unknown"
// only means they have never been pressed.
const PRESS_TIME_DOMAINS = new Set(['event', 'button', 'input_button']);

// Returns the signal for one entity change, or null when it is not a press.
function readEntityChange(entityId, previousState, state, attributes = {}) {
  // Coming back from unavailable restores an old state instead of a press.
  if ([undefined, null, 'unavailable'].includes(previousState) || [undefined, null, 'unavailable'].includes(state)) return null;
  if (previousState === state) return null;
  const domain = entityId.split('.')[0];
  const isPressTime = PRESS_TIME_DOMAINS.has(domain);
  if (!isPressTime && (previousState === 'unknown' || state === 'unknown')) return null;
  if (isPressTime && state === 'unknown') return null;
  const value = domain === 'event' ? String(attributes.event_type ?? '') : isPressTime ? '' : String(state);
  return encodeSignal('entity', entityId, value);
}

// Returns every value in one MQTT message as [field, value] pairs.
function readMqttFields(payload) {
  let parsed;
  try {
    parsed = JSON.parse(payload);
  } catch {
    parsed = payload;
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return payload === '' ? [] : [['', String(payload)]];
  return Object.entries(parsed)
    .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
    .map(([field, value]) => [field, String(value)]);
}

async function listDeviceTriggers(request, deviceId) {
  const triggers = await request({ type: 'device_automation/trigger/list', device_id: deviceId });
  // Triggers tied to an entity are ordinary state changes, and MQTT ones only
  // repeat a message that is already followed directly.
  return triggers
    .filter((trigger) => trigger.type && !trigger.entity_id && trigger.domain !== 'mqtt')
    .map(({ metadata, ...trigger }) => ({
      signal: encodeSignal('device', deviceId, trigger.domain, trigger.type, trigger.subtype ?? ''),
      trigger,
    }));
}

module.exports = { encodeSignal, decodeSignal, readEntityChange, readMqttFields, listDeviceTriggers };
