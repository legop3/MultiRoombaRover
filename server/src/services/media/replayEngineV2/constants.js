// Replay Engine Constants
// Purpose: Defines runtime constants and filesystem paths used by replay worker and build pipelines.
// Scope: Reads env-driven tuning values once and exposes immutable configuration values.
const path = require('path');
const { resolveDataDir } = require('../../../helpers/dataPaths');
const { loadConfig } = require('../../../configuration');

const FFMPEG_BIN = process.env.FFMPEG_BIN || 'ffmpeg';
const SEGMENT_ROOT = path.join(resolveDataDir(), 'replay-segments');
const SEGMENT_SECONDS = Math.max(1, Number.parseInt(process.env.REPLAY_SEGMENT_SECONDS || '1', 10));
const CLEANUP_INTERVAL_MS = Math.max(500, Number.parseInt(process.env.REPLAY_TICK_MS || '2000', 10));
const BUILD_GUARD_MS = Math.max(200, Number.parseInt(process.env.REPLAY_GUARD_MS || '1200', 10));
const TARGET_FPS = Math.max(10, Number.parseInt(process.env.REPLAY_TARGET_FPS || '30', 10));
const MAX_WIDTH = Math.max(320, Number.parseInt(process.env.REPLAY_MAX_WIDTH || '1280', 10));
const MAX_HEIGHT = Math.max(180, Number.parseInt(process.env.REPLAY_MAX_HEIGHT || '720', 10));
const MAX_BYTES = Math.floor(Number.parseFloat(process.env.REPLAY_MAX_OUTPUT_MB || '9.5') * 1024 * 1024);
// Segments are kept past the replay length so a build that starts late (for
// example while Discord answers) still finds the whole requested window.
const BUFFER_MARGIN_SECONDS = 25;

// Read on every use so a saved configuration change applies without a restart.
function getReplayDurationMs() {
  return loadConfig().replay.durationSeconds * 1000;
}

function getBufferMs() {
  return getReplayDurationMs() + BUFFER_MARGIN_SECONDS * 1000;
}

module.exports = {
  FFMPEG_BIN,
  SEGMENT_ROOT,
  SEGMENT_SECONDS,
  CLEANUP_INTERVAL_MS,
  BUILD_GUARD_MS,
  TARGET_FPS,
  MAX_WIDTH,
  MAX_HEIGHT,
  MAX_BYTES,
  getReplayDurationMs,
  getBufferMs,
};
