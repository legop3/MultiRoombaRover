// Replay Engine V2
// Purpose: Composes replay segment capture, indexing, replay assembly, and health tick orchestration.
// Scope: Exposes replay build/health APIs while delegating implementation to focused submodules.
const { execFile } = require('child_process');
const { promisify } = require('util');
const fsp = require('fs/promises');
const logger = require('../../../globals/logger').child('replayEngineV2');
const roverManager = require('../../rovers/roverManager');
const { roomAudioEvents } = require('../roomAudioService');
const { getRoomCameras, roomCameraEvents } = require('../roomCameraService');

const {
  SEGMENT_ROOT,
  CLEANUP_INTERVAL_MS,
  BUILD_GUARD_MS,
} = require('./constants');
const { runtime } = require('./state');
const { createWorkerManager } = require('./workerManager');
const { createSegmentStore } = require('./segmentStore');
const { renderSidebarVideo } = require('./sidebarRenderer');
const { createReplayBuilder } = require('./replayBuilder');
const { tryTriggerReplay, getReplayState, replayEvents } = require('./cooldown');
const {
  getReplaySources,
  validateSources,
  getDefaultWebSources,
  getDefaultDiscordSources,
} = require('./replaySources');
const { registerReplaySocketHooks } = require('./socketHooks');
const { startReplayPreview } = require('./preview');
const replayArchive = require('../replayArchiveService');
const { sleep } = require('../../../helpers/sleep');

const execFileAsync = promisify(execFile);
runtime.activeSegmentRoot = SEGMENT_ROOT;

function getActiveSegmentRoot() {
  return runtime.activeSegmentRoot;
}

const segmentStore = createSegmentStore({ getActiveSegmentRoot });
const workerManager = createWorkerManager({ getActiveSegmentRoot, onWorkerClosed: segmentStore.refreshIndexForWorker });
const replayBuilder = createReplayBuilder({
  execFileAsync,
  fsp,
  renderSidebarVideo: (options) => renderSidebarVideo({ ...options, execFileAsync }),
  getVideoEntriesForSource: segmentStore.getVideoEntriesForSource,
  getAudioEntriesForSource: segmentStore.getAudioEntriesForSource,
  getRoomAudioEntries: segmentStore.getRoomAudioEntries,
  overlapping: segmentStore.overlapping,
});
registerReplaySocketHooks({ tryTriggerReplay, validateSources, getDefaultWebSources });
startReplayPreview();

// `job` comes from createReplayJob; its creation time is the moment the button was pressed.
async function buildReplayVideoFresh(job) {
  // The segment covering the button press is still being written when a fast
  // request gets here, so wait for it before indexing.
  await sleep(Math.max(0, job.createdAt + BUILD_GUARD_MS - Date.now()));
  await tick();
  return replayBuilder.buildReplayVideo(job);
}

function getReplayHealthSnapshot() {
  return {
    ...segmentStore.getReplayHealthSnapshot({ roverManager, getRoomCameras }),
    archive: replayArchive.getArchiveStatus(),
  };
}

async function tick() {
  if (runtime.tickInFlight) return;
  runtime.tickInFlight = true;
  try {
    await workerManager.syncWorkers();
    await segmentStore.refreshSegmentIndex();
    await segmentStore.cleanupOldFiles();
  } finally {
    runtime.tickInFlight = false;
  }
}

async function start() {
  await fsp.mkdir(SEGMENT_ROOT, { recursive: true });
  runtime.activeSegmentRoot = SEGMENT_ROOT;
  logger.info('Replay engine using segment root', { segmentRoot: runtime.activeSegmentRoot });
  await segmentStore.bootstrapIndexFromDisk();
  await tick();
  if (runtime.cleanupTimer) clearInterval(runtime.cleanupTimer);
  runtime.cleanupTimer = setInterval(() => {
    tick().catch((err) => logger.warn('tick failed', err.message));
  }, CLEANUP_INTERVAL_MS);
}

roomAudioEvents.on('update', () => {
  tick().catch((err) => logger.warn('room audio update tick failed', err.message));
});

roomCameraEvents.on('update', () => {
  tick().catch((err) => logger.warn('room camera update tick failed', err.message));
});
roverManager.managerEvents.on('rover', () => {
  tick().catch((err) => logger.warn('rover update tick failed', err.message));
});
roverManager.managerEvents.on('private', () => {
  tick().catch((err) => logger.warn('private update tick failed', err.message));
});

start().catch((err) => {
  logger.warn('replay engine startup failed', err.message);
});

module.exports = {
  buildReplayVideo: buildReplayVideoFresh,
  tryTriggerReplay,
  getReplayState,
  replayEvents,
  getReplaySources,
  validateSources,
  getDefaultWebSources,
  getDefaultDiscordSources,
  getReplayHealthSnapshot,
};
