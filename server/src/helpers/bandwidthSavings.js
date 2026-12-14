// Bandwidth Savings Helper
// Purpose: Normalizes bandwidth-saving config and exposes tiny policy helpers.
// Scope: Keeps cross-service video/tab/spectator decisions consistent without
// making individual services duplicate the validated database configuration contract.
const { loadConfig } = require('../configuration');

const VIDEO_MODES = new Set(['snapshots', 'live']);

const DEFAULT_BANDWIDTH_SAVINGS = Object.freeze({
  pauseHiddenRoverVideo: false,
  nonTurnVideo: Object.freeze({
    mode: 'snapshots',
    userThreshold: 0,
  }),
  externalSpectatorVideo: 'snapshots',
});

function normalizeEnum(value, allowed, fallback) {
  /*
    Tests and direct helper callers can still supply incomplete objects even
    though the database rejects invalid persisted values. Conservative fallback
    here keeps policy behavior safe at that secondary boundary.
  */
  const normalized = typeof value === 'string' ? value.trim() : '';
  return allowed.has(normalized) ? normalized : fallback;
}

function normalizeBoolean(value, fallback) {
  /*
    Treating strings such as "false" as truthy would silently enable a policy.
    Persisted values are schema-validated, while this guard protects direct
    helper calls and focused tests from the same JavaScript coercion trap.
  */
  return typeof value === 'boolean' ? value : fallback;
}

function normalizeNonTurnVideo(value) {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const threshold = Number(raw.userThreshold);
  /*
    userThreshold is intentionally "greater than", not "greater than or equal".
    A value of 4 means the first four controllable users can keep live non-turn
    video, and the fifth controllable user activates snapshot saving. Invalid
    or negative values fall back to zero, which preserves always-on snapshots
    for any real non-turn participant.
  */
  const userThreshold = Number.isFinite(threshold) ? Math.max(0, Math.floor(threshold)) : 0;
  return {
    mode: normalizeEnum(raw.mode, VIDEO_MODES, DEFAULT_BANDWIDTH_SAVINGS.nonTurnVideo.mode),
    userThreshold,
  };
}

function buildBandwidthSavingsPolicy(config = loadConfig()) {
  const raw = config.bandwidthSavings || {};
  return {
    pauseHiddenRoverVideo: normalizeBoolean(
      raw.pauseHiddenRoverVideo,
      DEFAULT_BANDWIDTH_SAVINGS.pauseHiddenRoverVideo,
    ),
    nonTurnVideo: normalizeNonTurnVideo(raw.nonTurnVideo),
    externalSpectatorVideo: normalizeEnum(
      raw.externalSpectatorVideo,
      VIDEO_MODES,
      DEFAULT_BANDWIDTH_SAVINGS.externalSpectatorVideo,
    ),
  };
}

function getBandwidthSavingsPolicy() {
  /*
    The configuration service returns an in-memory snapshot, so rebuilding this
    small normalized object per caller is cheap and immediately follows a newly
    applied revision. Tests may still supply explicit documents directly.
  */
  return buildBandwidthSavingsPolicy(loadConfig());
}

function shouldUseSnapshotsForNonTurnVideo({ controllableUserCount = 0 } = {}) {
  const { nonTurnVideo } = getBandwidthSavingsPolicy();
  if (nonTurnVideo.mode !== 'snapshots') return false;
  /*
    The threshold is evaluated centrally so MediaMTX auth, socket-issued video
    tokens, PTZ authorization, and browser session state all agree. Using a
    strict greater-than comparison makes the configured value read like the
    maximum number of controllable users allowed before snapshots start.
  */
  return Math.max(0, Number(controllableUserCount) || 0) > nonTurnVideo.userThreshold;
}

function shouldUseSnapshotsForExternalSpectatorVideo() {
  return getBandwidthSavingsPolicy().externalSpectatorVideo === 'snapshots';
}

module.exports = {
  DEFAULT_BANDWIDTH_SAVINGS,
  buildBandwidthSavingsPolicy,
  getBandwidthSavingsPolicy,
  shouldUseSnapshotsForNonTurnVideo,
  shouldUseSnapshotsForExternalSpectatorVideo,
};
