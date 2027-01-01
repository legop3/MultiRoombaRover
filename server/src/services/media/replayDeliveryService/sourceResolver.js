// Turns typed source names ("rover one, kitchen") into replay sources, with fuzzy matching.
const Fuse = require('fuse.js');
const { normalizeText, normalizeSearchText, compactJoin } = require('../../../helpers/text');
const { normalizeReplaySources, sourceKey, describeSource } = require('./replayJob');

const FUZZY_THRESHOLD = 0.42;
const MAX_SUGGESTIONS = 4;

function createReplaySourceResolver({ rovers, getReplaySources, getDefaultDiscordSources, validateSources }) {
  function buildAllowedCandidates() {
    return getReplaySources().map((source) => ({
      type: source.type,
      id: String(source.id),
      label: source.label || source.id,
      access: 'allowed',
      reason: null,
    }));
  }

  function buildDeniedRoverCandidates(allowedKeys) {
    const denied = [];
    for (const record of rovers.values()) {
      const candidate = {
        type: 'rover',
        id: String(record.id),
        label: record.meta?.name || record.name || record.id,
        access: 'denied',
        reason: record.private?.enabled && !record.privateOpen
          ? 'that rover is private right now'
          : 'that rover is not replayable from Discord right now',
      };
      if (!allowedKeys.has(sourceKey(candidate))) denied.push(candidate);
    }
    return denied;
  }

  function buildCandidates() {
    const allowed = buildAllowedCandidates();
    const allowedKeys = new Set(allowed.map(sourceKey));
    return [...allowed, ...buildDeniedRoverCandidates(allowedKeys)].map((source) => ({
      ...source,
      qualifiedId: `${source.type}:${source.id}`,
      searchLabel: normalizeSearchText(source.label),
      searchId: normalizeSearchText(source.id),
    }));
  }

  function createFuse(candidates) {
    return new Fuse(candidates, {
      includeScore: true,
      threshold: FUZZY_THRESHOLD,
      ignoreLocation: true,
      keys: [
        { name: 'label', weight: 0.52 },
        { name: 'id', weight: 0.26 },
        { name: 'qualifiedId', weight: 0.18 },
        { name: 'type', weight: 0.04 },
      ],
    });
  }

  function suggestions(candidates) {
    const allowed = candidates.filter((entry) => entry.access === 'allowed').slice(0, MAX_SUGGESTIONS);
    if (!allowed.length) return '';
    return ` Did you mean: ${compactJoin(allowed.map(describeSource))}?`;
  }

  function findForToken(token, candidates, fuse) {
    const cleaned = normalizeSearchText(token);
    const [prefix, rest] = cleaned.includes(':') ? cleaned.split(':', 2) : [null, cleaned];
    const exact = candidates.find((entry) => (
      (!prefix || entry.type === prefix) &&
      (entry.searchId === rest || entry.searchLabel === rest || normalizeSearchText(entry.qualifiedId) === cleaned)
    ));
    if (exact) return exact;
    return fuse.search(cleaned).map((entry) => entry.item).find((entry) => !prefix || entry.type === prefix) || null;
  }

  function resolve(query) {
    const cleaned = normalizeSearchText(query);
    if (!cleaned || cleaned === 'all' || cleaned === '*') {
      const sources = getDefaultDiscordSources();
      return sources.length
        ? { sources: normalizeReplaySources(sources), defaulted: true }
        : { error: 'Replay denied: no default Discord replay sources are available.' };
    }

    const candidates = buildCandidates();
    const fuse = createFuse(candidates);
    const selected = [];
    const denied = [];
    const unmatched = [];
    normalizeText(query).split(',').map((token) => token.trim()).filter(Boolean).forEach((token) => {
      const match = findForToken(token, candidates, fuse);
      if (!match) {
        unmatched.push(token);
      } else if (match.access !== 'allowed') {
        denied.push(match);
      } else {
        selected.push({ type: match.type, id: match.id, label: match.label });
      }
    });

    if (denied.length) {
      const deniedText = compactJoin(denied.map((entry) => `${describeSource(entry)} (${entry.reason})`));
      return { error: `Replay denied: ${deniedText}.` };
    }
    if (unmatched.length) return { error: `No replay source matched "${unmatched[0]}".${suggestions(candidates)}` };

    const sources = validateSources(selected);
    return sources.length
      ? { sources: normalizeReplaySources(sources), defaulted: false }
      : { error: `No replay source matched "${normalizeText(query)}".${suggestions(candidates)}` };
  }

  return { resolve };
}

module.exports = { createReplaySourceResolver };
