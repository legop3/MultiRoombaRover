const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const { resolveDataPath } = require('../../helpers/dataPaths');
const logger = require('../../globals/logger').child('speakerMixer');

const store = resolveDataPath('speaker-source-gains.json');
const sourceGainEvents = new EventEmitter();
const channels = new Map();
let overrides = new Map();

function validGain(value) {
  return Number.isFinite(value) && value >= 0 && value <= 4;
}

try {
  const saved = JSON.parse(fs.readFileSync(store, 'utf8'));
  overrides = new Map(Object.entries(saved).filter(([, value]) => validGain(value)));
} catch (error) {
  if (error.code !== 'ENOENT') logger.warn('Could not load speaker source gains', error.message);
}

function registerSourceChannel({ id, label, defaultGain = 1 }) {
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id) ||
      typeof label !== 'string' || !label.trim() || !validGain(defaultGain)) {
    throw new Error('Invalid speaker mixer channel');
  }
  if (channels.has(id)) throw new Error(`Duplicate speaker mixer channel: ${id}`);
  channels.set(id, { id, label, defaultGain });
  sourceGainEvents.emit('change');
  return id;
}

function getSourceGain(id) {
  const channel = channels.get(id);
  return channel ? overrides.get(id) ?? channel.defaultGain : 1;
}

function getSourceChannels() {
  return [...channels.values()].map(channel => ({ ...channel, gain: getSourceGain(channel.id) }));
}

function setSourceGains(changes) {
  const entries = Object.entries(changes ?? {});
  if (!entries.length || entries.some(([id, gain]) => !channels.has(id) || !validGain(gain))) {
    throw new Error('Select registered channels and set gains between 0 and 4');
  }
  if (entries.every(([id, gain]) => getSourceGain(id) === gain)) return;

  const next = new Map(overrides);
  for (const [id, gain] of entries) next.set(id, gain);
  fs.mkdirSync(path.dirname(store), { recursive: true });
  const temporary = `${store}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(temporary, JSON.stringify(Object.fromEntries(next)) + '\n', { mode: 0o600 });
    fs.renameSync(temporary, store);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  overrides = next;
  sourceGainEvents.emit('change');
}

module.exports = { registerSourceChannel, getSourceGain, getSourceChannels, setSourceGains, sourceGainEvents };
