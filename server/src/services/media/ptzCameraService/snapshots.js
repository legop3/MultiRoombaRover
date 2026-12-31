// Watches the camera's latest snapshot file and announces new frames.
const fs = require('fs/promises');
const path = require('path');
const { resolveRoverSnapshotDir } = require('../../../helpers/dataPaths');

const SNAPSHOT_POLL_MS = 300;

function createSnapshotPoller({ camera, cameraId, events, streamPath }) {
  const { logger } = camera;
  const filePath = path.join(resolveRoverSnapshotDir(), `${streamPath}.jpg`);
  let timer = null;
  let latest = null;

  async function pollSnapshot() {
    try {
      const stats = await fs.stat(filePath);
      if (latest?.mtimeMs && stats.mtimeMs <= latest.mtimeMs) return;
      const buffer = await fs.readFile(filePath);
      latest = { frame: buffer, ts: stats.mtimeMs || Date.now(), error: null, mtimeMs: stats.mtimeMs };
      if (camera.isRetired()) return;
      events.emit('snapshot:frame', { id: cameraId, buffer, ts: latest.ts });
    } catch (err) {
      latest = {
        ...(latest || {}),
        error: err.code === 'ENOENT' ? 'Snapshot missing' : err.message,
      };
      if (camera.isRetired()) return;
      events.emit('snapshot:status', { id: cameraId, error: latest.error });
    }
  }

  function start() {
    if (timer) return;
    timer = setInterval(() => {
      pollSnapshot().catch((err) => logger.warn('snapshot poll failed', { error: err.message }));
    }, SNAPSHOT_POLL_MS);
  }

  return { start, getLatest: () => latest, dispose: () => clearInterval(timer) };
}

module.exports = { createSnapshotPoller };
