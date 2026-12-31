// This server's identity and polling settings, read from the live configuration.
const { v4: uuidv4 } = require('uuid');
const { loadConfig } = require('../../../configuration');

const DEFAULT_POLL_INTERVAL_MS = 30000;
const DEFAULT_REQUEST_TIMEOUT_MS = 5000;
/*
  This id exists only for this Node process. That is enough to detect self
  aliases during a poll cycle because every public URL that reaches this same
  running server returns the same generated value.
*/
const INSTANCE_ID = uuidv4();
let interInstanceConfig = loadConfig().interInstance || {};

// Replacing this single reference updates request timeouts, identity fields,
// directory URLs and the poll interval together.
function setConfig(nextConfig) {
  interInstanceConfig = nextConfig;
}

function asTrimmedString(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeBaseUrl(value) {
  const raw = asTrimmedString(value);
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    parsed.hash = '';
    parsed.search = '';
    return parsed.toString().replace(/\/$/, '');
  } catch {
    return '';
  }
}

function isEnabled() {
  return Boolean(interInstanceConfig.enabled);
}

function requestTimeoutMs() {
  const value = Number(interInstanceConfig.requestTimeoutMs);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_REQUEST_TIMEOUT_MS;
}

function pollIntervalMs() {
  const value = Number(interInstanceConfig.pollIntervalMs);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_POLL_INTERVAL_MS;
}

function ownPublicUrl() {
  return normalizeBaseUrl(loadConfig().publicUrl);
}

function directoryUrls() {
  if (!Array.isArray(interInstanceConfig.directoryUrls)) return [];
  return interInstanceConfig.directoryUrls.map((url) => asTrimmedString(url)).filter(Boolean);
}

function buildPublicUrl(pathname) {
  const base = ownPublicUrl();
  if (!base || !pathname) return null;
  return `${base}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

function publicProfile() {
  const publicUrl = ownPublicUrl();
  const profileConfig = interInstanceConfig.profile || {};
  return {
    id: INSTANCE_ID,
    name: asTrimmedString(profileConfig.name) || publicUrl || 'Rover server',
    description: asTrimmedString(profileConfig.description),
    color: asTrimmedString(profileConfig.color),
    publicUrl,
  };
}

module.exports = {
  INSTANCE_ID,
  setConfig,
  asTrimmedString,
  normalizeBaseUrl,
  isEnabled,
  requestTimeoutMs,
  pollIntervalMs,
  directoryUrls,
  ownPublicUrl,
  buildPublicUrl,
  publicProfile,
};
