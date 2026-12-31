// Fetches the directory and each listed server, and keeps one entry per real server.
const logger = require('../../../globals/logger').child('interInstanceService');
const {
  INSTANCE_ID,
  asTrimmedString,
  normalizeBaseUrl,
  requestTimeoutMs,
  directoryUrls,
  ownPublicUrl,
} = require('./profile');
const { INFO_PATH } = require('./httpRoutes');

const remoteInstances = new Map();

function normalizeDirectoryEntry(entry) {
  if (typeof entry === 'string') {
    const url = normalizeBaseUrl(entry);
    return url ? { url, name: '' } : null;
  }
  if (!entry || typeof entry !== 'object') return null;
  const url = normalizeBaseUrl(entry.url || entry.baseUrl || entry.publicUrl);
  if (!url) return null;
  return {
    url,
    name: asTrimmedString(entry.name),
  };
}

function uniqueDirectoryEntries(entries) {
  const seen = new Set();
  return entries.filter((entry) => {
    if (!entry?.url || seen.has(entry.url)) return false;
    seen.add(entry.url);
    return true;
  });
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), requestTimeoutMs());
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { Accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDirectoryEntries() {
  const urls = directoryUrls();
  const lists = await Promise.allSettled(urls.map((url) => fetchJson(url)));
  const entries = [];
  lists.forEach((result, idx) => {
    if (result.status !== 'fulfilled') {
      logger.warn('Directory fetch failed', { url: urls[idx], error: result.reason?.message || String(result.reason) });
      return;
    }
    if (!Array.isArray(result.value)) {
      logger.warn('Directory response was not an array', { url: urls[idx] });
      return;
    }
    result.value.forEach((entry) => {
      const normalized = normalizeDirectoryEntry(entry);
      if (normalized) entries.push(normalized);
    });
  });
  const self = ownPublicUrl();
  return uniqueDirectoryEntries(entries).filter((entry) => entry.url !== self);
}

function normalizeRemotePayload(entry, payload) {
  const instance = payload?.instance && typeof payload.instance === 'object' ? payload.instance : {};
  /*
    Remote payloads are intentionally additive. Every read below has a passive
    fallback so older or partially configured servers still produce a useful
    listing instead of breaking the whole directory view.
  */
  return {
    url: entry.url,
    online: true,
    lastSuccessAt: Date.now(),
    lastError: null,
    latencyMs: null,
    instance: {
      ...instance,
      id: asTrimmedString(instance.id),
      name: asTrimmedString(instance.name) || entry.name || entry.url,
      publicUrl: normalizeBaseUrl(instance.publicUrl) || entry.url,
      description: asTrimmedString(instance.description),
      color: asTrimmedString(instance.color),
      features: instance.features && typeof instance.features === 'object' ? instance.features : {},
    },
    roster: Array.isArray(payload?.roster) ? payload.roster : [],
    users: Array.isArray(payload?.users) ? payload.users : [],
    roomCameras: Array.isArray(payload?.roomCameras) ? payload.roomCameras : [],
    socials: Array.isArray(payload?.socials) ? payload.socials : [],
  };
}

function remoteIdentityKey(remote) {
  const advertisedId = asTrimmedString(remote?.instance?.id);
  if (advertisedId) return `id:${advertisedId}`;
  const advertisedPublicUrl = normalizeBaseUrl(remote?.instance?.publicUrl);
  if (advertisedPublicUrl) return `url:${advertisedPublicUrl}`;
  return `url:${normalizeBaseUrl(remote?.url) || remote?.url || ''}`;
}

function isSelfRemote(remote) {
  if (asTrimmedString(remote?.instance?.id) === INSTANCE_ID) return true;
  const self = ownPublicUrl();
  const remotePublicUrl = normalizeBaseUrl(remote?.instance?.publicUrl);
  const remoteUrl = normalizeBaseUrl(remote?.url);
  return Boolean(self && (remotePublicUrl === self || remoteUrl === self));
}

function preferRemoteEntry(current, candidate) {
  /*
    When the directory has multiple URLs for one instance, keep the healthier
    entry. Online data beats offline placeholders, and lower latency is a useful
    tiebreaker when two aliases both work.
  */
  if (!current) return candidate;
  if (candidate.online && !current.online) return candidate;
  if (!candidate.online && current.online) return current;
  if (candidate.online && current.online) {
    const currentLatency = Number.isFinite(current.latencyMs) ? current.latencyMs : Infinity;
    const candidateLatency = Number.isFinite(candidate.latencyMs) ? candidate.latencyMs : Infinity;
    return candidateLatency < currentLatency ? candidate : current;
  }
  const currentName = asTrimmedString(current?.instance?.name);
  const candidateName = asTrimmedString(candidate?.instance?.name);
  return !currentName && candidateName ? candidate : current;
}

function replaceRemoteInstances(nextEntries) {
  const deduped = new Map();
  nextEntries.forEach((entry) => {
    if (!entry || isSelfRemote(entry)) return;
    const key = remoteIdentityKey(entry);
    deduped.set(key, preferRemoteEntry(deduped.get(key), entry));
  });
  remoteInstances.clear();
  Array.from(deduped.values()).forEach((entry) => {
    remoteInstances.set(remoteIdentityKey(entry), entry);
  });
}

function markOffline(entry, error) {
  const previous = remoteInstances.get(`url:${entry.url}`) || {};
  return {
    ...previous,
    url: entry.url,
    online: false,
    lastError: error?.message || String(error || 'Unknown error'),
    instance: {
      ...(previous.instance || {}),
      name: previous.instance?.name || entry.name || entry.url,
      publicUrl: previous.instance?.publicUrl || entry.url,
    },
    roster: previous.roster || [],
    users: previous.users || [],
    roomCameras: previous.roomCameras || [],
    socials: previous.socials || [],
  };
}

async function pollRemoteInstance(entry) {
  const start = Date.now();
  try {
    const payload = await fetchJson(`${entry.url}${INFO_PATH}`);
    const normalized = normalizeRemotePayload(entry, payload);
    normalized.latencyMs = Date.now() - start;
    return normalized;
  } catch (err) {
    return markOffline(entry, err);
  }
}

async function fetchRemoteInstances() {
  const entries = await fetchDirectoryEntries();
  return Promise.all(entries.map((entry) => pollRemoteInstance(entry)));
}

function listRemoteInstances() {
  return Array.from(remoteInstances.values()).sort((a, b) =>
    String(a.instance?.name || a.url).localeCompare(String(b.instance?.name || b.url)),
  );
}

function clearRemoteInstances() {
  remoteInstances.clear();
}

module.exports = {
  fetchRemoteInstances,
  replaceRemoteInstances,
  listRemoteInstances,
  clearRemoteInstances,
};
