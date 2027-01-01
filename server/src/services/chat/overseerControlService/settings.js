// Overseer Settings
// Purpose: Holds the overseer's applied configuration. Everyone reads the same object, so a saved change reaches them all at once.
const { Ollama } = require('ollama');
const { loadConfig } = require('../../../configuration');
const { DEFAULT_NAME, DEFAULT_GATE_INTERVAL_MS, normalizeMs } = require('./constants');

const RUN_MODE_AUTONOMOUS = 'autonomous';
const RUN_MODE_DIRECT_ADDRESS = 'directAddress';

const settings = {};

function normalizeNameMentionText(value) {
  return String(value || '')
    .toLowerCase()
    // Mention detection is intentionally literal to the configured name. The
    // only normalization here is presentation-level cleanup so punctuation and
    // repeated whitespace do not decide whether the configured name appears.
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function applySettings(config = {}) {
  const name = String(config.name || DEFAULT_NAME).trim() || DEFAULT_NAME;
  const directAddressMode = String(config.mode || '').trim() === RUN_MODE_DIRECT_ADDRESS;
  const ollamaUrl = String(config.ollamaServer || '').trim();
  Object.assign(settings, {
    enabled: Boolean(config.enabled),
    observeOnly: config.observeOnly !== false,
    name,
    runMode: directAddressMode ? RUN_MODE_DIRECT_ADDRESS : RUN_MODE_AUTONOMOUS,
    directAddressMode,
    model: String(config.model || '').trim(),
    ollamaUrl,
    gateIntervalMs: normalizeMs(Number(config.gateIntervalMs), DEFAULT_GATE_INTERVAL_MS),
    postToolsOnlyMessages: Boolean(config.postToolsOnlyMessages),
    tiebreakerEnable: Boolean(config.tiebreakerEnable),
    runWhileNoPeopleOnline: Boolean(config.runWhileNoPeopleOnline),
    profileImageUrl: String(config.profileImageUrl || '').trim() || null,
    ollamaClient: ollamaUrl ? new Ollama({ host: ollamaUrl }) : null,
  });
}

// The part of the settings shown to admins next to the live status.
function describeSettings() {
  const {
    enabled, runMode, observeOnly, name, model, ollamaUrl, gateIntervalMs,
    postToolsOnlyMessages, tiebreakerEnable, runWhileNoPeopleOnline,
  } = settings;
  return {
    enabled, runMode, observeOnly, name, model, ollamaUrl, gateIntervalMs,
    postToolsOnlyMessages, tiebreakerEnable, runWhileNoPeopleOnline,
  };
}

function mentionsConfiguredName(text) {
  const configuredName = normalizeNameMentionText(settings.name);
  if (!configuredName) return false;

  // Pad both sides with spaces so a configured name only matches as a whole
  // normalized phrase. For example, "The Overseer" matches "hey, The Overseer"
  // but not "The Overseerish".
  return ` ${normalizeNameMentionText(text)} `.includes(` ${configuredName} `);
}

applySettings(loadConfig().overseerControl || {});

module.exports = { settings, applySettings, describeSettings, mentionsConfiguredName };
