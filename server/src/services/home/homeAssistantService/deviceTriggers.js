// Home Assistant Device Triggers
// Purpose: Finds and names the button presses that Home Assistant devices can report.
// Scope: Zigbee2MQTT publishes its remotes this way by default, without any extra entities.

const REPLAY_WINDOW_MS = 2000;

// A trigger is stored as "deviceId/domain/type/subtype".
function toKey(trigger) {
  return [trigger.device_id, trigger.domain, trigger.type, trigger.subtype ?? ''].join('/');
}

function parseKey(key) {
  const [deviceId, domain, type, ...subtype] = String(key).split('/');
  if (!deviceId || !domain || !type) throw new Error('Invalid device button');
  return { platform: 'device', device_id: deviceId, domain, type, subtype: subtype.join('/') };
}

async function listDeviceTriggers(connection, deviceId) {
  const triggers = await connection.request({ type: 'device_automation/trigger/list', device_id: deviceId });
  // Triggers tied to an entity are state changes such as "light turned on".
  return triggers.filter((trigger) => trigger.type && !trigger.entity_id);
}

async function resolveDeviceTrigger(connection, key) {
  const wanted = parseKey(key);
  // Home Assistant accepts an MQTT trigger before the device has ever sent it,
  // and starts it once Zigbee2MQTT announces that button.
  if (wanted.domain === 'mqtt') return wanted;
  const match = (await listDeviceTriggers(connection, wanted.device_id)).find((trigger) => toKey(trigger) === key);
  if (!match) throw new Error('The device no longer offers this button');
  const { metadata, ...trigger } = match;
  return trigger;
}

/*
  Some MQTT devices leave their last press stored on the broker, which replays
  it to every new subscriber. Presses right after subscribing are therefore
  ignored, or old ones would fire on every startup and reconnect.
*/
async function subscribeToPresses(connection, trigger, onPress) {
  const startedAt = Date.now();
  return connection.subscribe({ type: 'subscribe_trigger', trigger }, (event) => {
    if (Date.now() - startedAt >= REPLAY_WINDOW_MS) onPress(event);
  });
}

async function listButtonDevices(connection) {
  const registry = await connection.request({ type: 'config/device_registry/list' });
  const devices = registry.filter((device) => !device.disabled_by && device.entry_type !== 'service');
  const results = await Promise.allSettled(devices.map((device) => listDeviceTriggers(connection, device.id)));
  return devices
    .map((device, index) => ({
      id: device.id,
      name: device.name_by_user || device.name || device.id,
      triggers: (results[index].value || []).map((trigger) => ({
        key: toKey(trigger),
        label: trigger.domain === 'mqtt' && trigger.type === 'action'
          ? trigger.subtype
          : [trigger.subtype, trigger.type].filter(Boolean).join(' '),
      })).sort((a, b) => a.label.localeCompare(b.label)),
    }))
    .filter((device) => device.triggers.length)
    .sort((a, b) => a.name.localeCompare(b.name));
}

module.exports = { REPLAY_WINDOW_MS, parseKey, resolveDeviceTrigger, subscribeToPresses, listButtonDevices };
