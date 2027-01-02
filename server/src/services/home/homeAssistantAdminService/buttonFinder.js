// Home Assistant Button Finder
// Purpose: Reports whatever happens in Home Assistant while an administrator presses a real button.
// Scope: Listens broadly for a short time; the saved mapping later follows only the one chosen signal.
const { sleep } = require('../../../helpers/sleep');
const { encodeSignal, readEntityChange, readMqttFields, listDeviceTriggers } = require('../homeAssistantService/signals');

// Long enough to hear the usual background traffic before the real press.
const QUIET_MS = 4000;
const SETUP_TIMEOUT_MS = 20000;
const MAX_VALUE_LENGTH = 64;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}/;

// Measurements and timestamps are new in nearly every message and would bury
// the press, so the finder leaves them out.
const looksLikePress = (value) => value.length <= MAX_VALUE_LENGTH
  && !DATE_PATTERN.test(value) && (value === '' || Number.isNaN(Number(value)));

async function followMqtt(connection, report) {
  await connection.subscribeMessage(({ topic, payload, retain }) => {
    // Skip stored messages and what rover servers publish about themselves.
    if (retain || topic.startsWith('multirover/')) return;
    for (const [field, value] of readMqttFields(payload)) {
      if (!looksLikePress(value)) continue;
      report({
        signal: encodeSignal('mqtt', topic, field, value),
        name: `${topic.split('/').at(-1)}: ${value}`,
        detail: `MQTT ${topic}${field ? `, ${field}` : ''}. Counts every message.`,
      });
    }
  }, { type: 'mqtt/subscribe', topic: '#' });
}

async function followEntities(connection, report) {
  await connection.subscribeEvents(({ data: { entity_id: entityId, old_state: previous, new_state: next } }) => {
    if (next && !looksLikePress(next.state) && !entityId.match(/^(event|button|input_button)\./)) return;
    const signal = readEntityChange(entityId, previous?.state, next?.state, next?.attributes);
    if (!signal) return;
    const value = JSON.parse(signal)[2];
    report({
      signal,
      name: [next.attributes.friendly_name || entityId, value].filter(Boolean).join(': '),
      detail: `Entity ${entityId}. Counts each change.`,
    });
  }, 'state_changed');
}

async function followDevices(connection, report) {
  const request = (message) => connection.sendMessagePromise(message);
  const devices = (await request({ type: 'config/device_registry/list' }))
    .filter((device) => !device.disabled_by && device.entry_type !== 'service');
  const results = await Promise.allSettled(devices.map((device) => listDeviceTriggers(request, device.id)));
  const buttons = devices.flatMap((device, index) => (results[index].value || []).map(({ signal, trigger }) => ({
    trigger,
    signal,
    name: `${device.name_by_user || device.name || device.id}: ${trigger.subtype || trigger.type}`,
    detail: `${trigger.domain} device, ${trigger.type}. Counts every press.`,
  })));
  if (!buttons.length) return;
  await connection.subscribeMessage(({ variables }) => {
    const { trigger, ...button } = buttons[Number(variables.trigger.id)];
    report(button);
  }, { type: 'subscribe_trigger', trigger: buttons.map(({ trigger }, index) => ({ ...trigger, id: String(index) })) });
}

// Resolves once background traffic is known and real presses will be reported.
async function startButtonFinder(connection, onPress) {
  const background = new Set();
  let listening = false;
  const report = (press) => {
    if (!listening) background.add(press.signal);
    else if (!background.has(press.signal)) onPress(press);
  };
  // A missing integration, such as MQTT, must not stop the other sources.
  const results = await Promise.allSettled([followMqtt, followEntities, followDevices]
    .map((followSource) => Promise.race([
      followSource(connection, report),
      // The library never answers a subscription whose connection has dropped.
      sleep(SETUP_TIMEOUT_MS).then(() => { throw new Error('Home Assistant did not reply in time'); }),
    ])));
  if (results.every(({ status }) => status === 'rejected')) throw new Error('Home Assistant refused to share button presses');
  await sleep(QUIET_MS);
  listening = true;
}

module.exports = { startButtonFinder };
