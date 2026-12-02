const fs = require('fs');
const path = require('path');
const EventEmitter = require('events');
const { resolveDataPath } = require('../../helpers/dataPaths');
const logger = require('../../globals/logger').child('speakerMixer');

const store = resolveDataPath('speaker-source-gains.json');
const sourceGainEvents = new EventEmitter();
const channels = new Map();
let overrides = new Map();

function validGainDb(value) {
  return Number.isFinite(value) && value >= -12 && value <= 12 && Number.isInteger(value * 10);
}

function savedSettings(value) {
  if (validGainDb(value?.gainDb) && typeof value.muted === 'boolean') return value;
  // Convert saved linear gains from the previous mixer scale.
  if (!Number.isFinite(value) || value < 0 || value > 4) return null;
  if (value === 0) return { gainDb: 0, muted: true };
  return { gainDb: Math.max(-12, Math.min(12, Math.round(200 * Math.log10(value)) / 10)), muted: false };
}

try {
  const saved = JSON.parse(fs.readFileSync(store, 'utf8'));
  for (const [id, value] of Object.entries(saved)) {
    const settings = savedSettings(value);
    if (settings) overrides.set(id, settings);
  }
} catch (error) {
  if (error.code !== 'ENOENT') logger.warn('Could not load speaker source gains', error.message);
}

function registerSourceChannel({ id, label, defaultGainDb = 0 }) {
  if (typeof id !== 'string' || !/^[a-z][a-z0-9-]*$/.test(id) ||
      typeof label !== 'string' || !label.trim() || !validGainDb(defaultGainDb)) {
    throw new Error('Invalid speaker mixer channel');
  }
  if (channels.has(id)) throw new Error(`Duplicate speaker mixer channel: ${id}`);
  channels.set(id, { id, label, defaultGainDb });
  sourceGainEvents.emit('change');
  return id;
}

function settingsFor(channel) {
  return overrides.get(channel.id) ?? { gainDb: channel.defaultGainDb, muted: false };
}

function getSourceGain(id) {
  const channel = channels.get(id);
  if (!channel) return 1;
  const { gainDb, muted } = settingsFor(channel);
  return muted ? 0 : 10 ** (gainDb / 20);
}

function getSourceChannels() {
  return [...channels.values()].map(channel => ({ ...channel, ...settingsFor(channel) }));
}

function setSourceGains(changes) {
  const entries = Object.entries(changes ?? {});
  if (!entries.length) throw new Error('Select a speaker mixer channel');
  const next = new Map(overrides);
  let changed = false;
  for (const [id, patch] of entries) {
    const channel = channels.get(id);
    if (!channel || !patch || typeof patch !== 'object' || Array.isArray(patch)) {
      throw new Error('Invalid speaker mixer channel settings');
    }
    const previous = settingsFor(channel);
    const fields = Object.keys(patch);
    const updated = { ...previous, ...patch };
    if (!fields.length || fields.some(key => key !== 'gainDb' && key !== 'muted') ||
        !validGainDb(updated.gainDb) || typeof updated.muted !== 'boolean') {
      throw new Error('Use 0.1 dB steps from −12 to +12 dB and a boolean mute');
    }
    if (updated.gainDb !== previous.gainDb || updated.muted !== previous.muted) {
      next.set(id, updated);
      changed = true;
    }
  }
  if (!changed) return;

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
