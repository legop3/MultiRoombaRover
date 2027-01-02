// Replay Preview
// Purpose: Keeps a few tiny pictures per camera so the replay panel can show what a replay would contain.
// Scope: Shrinks snapshots other services already produce; it never decodes video itself.
const sharp = require('sharp');
const io = require('../../../globals/io');
const logger = require('../../../globals/logger').child('replayPreview');
const { passesMode } = require('../../access/modeManager');
const { allowsSpectatorMedia } = require('../../access/authService/spectatorMedia');
const { getRoverSnapshotState } = require('../../rovers/roverSnapshotService');
const { getRoomCameraState } = require('../roomCameraService');
const ptzCameraService = require('../ptzCameraService');
const { getReplayDurationMs } = require('./constants');
const { getReplaySources } = require('./replaySources');

const PREVIEW_FRAMES = 6;
const PREVIEW_WIDTH = 96;
const MAX_WATCHED_SOURCES = 3;

const framesByKey = new Map();
const keysBySocket = new Map();

const keyOf = (source) => `${source.type}:${source.id}`;

function getLatestSnapshot(source) {
  if (source.type === 'rover') return getRoverSnapshotState(source.id);
  if (source.type === 'room') return getRoomCameraState(source.id);
  return ptzCameraService.getSnapshotState();
}

// Access is checked on every send because a rover can become private while someone is watching.
function getAllowedKeys(socket) {
  if (!passesMode(socket) || !allowsSpectatorMedia(socket)) return new Set();
  return new Set(getReplaySources(socket).map(keyOf));
}

async function captureFrame(source, oldestTs) {
  const key = keyOf(source);
  const frames = (framesByKey.get(key) || []).filter((frame) => frame.ts >= oldestTs);
  framesByKey.set(key, frames);
  const snapshot = getLatestSnapshot(source);
  // An unchanged or expired snapshot means the camera stopped, so leave a gap.
  if (!snapshot?.frame || snapshot.ts < oldestTs || snapshot.ts === frames.at(-1)?.ts) return null;
  const jpeg = await sharp(snapshot.frame).resize({ width: PREVIEW_WIDTH }).jpeg({ quality: 50 }).toBuffer();
  const frame = { key, ts: snapshot.ts, image: `data:image/jpeg;base64,${jpeg.toString('base64')}` };
  frames.push(frame);
  return frame;
}

async function capture() {
  const sources = getReplaySources();
  const activeKeys = new Set(sources.map(keyOf));
  for (const key of framesByKey.keys()) if (!activeKeys.has(key)) framesByKey.delete(key);

  const oldestTs = Date.now() - getReplayDurationMs();
  const results = await Promise.allSettled(sources.map((source) => captureFrame(source, oldestTs)));
  const added = results.map((result) => result.value).filter(Boolean);
  if (!added.length) return;

  for (const [socketId, keys] of keysBySocket) {
    const socket = io.sockets.sockets.get(socketId);
    if (!socket) continue;
    const allowed = getAllowedKeys(socket);
    const frames = added.filter((frame) => keys.has(frame.key) && allowed.has(frame.key));
    // The server's clock goes along so a wrong browser clock cannot shift the strip.
    if (frames.length) socket.emit('replayPreview:frames', { now: Date.now(), frames });
  }
}

function startReplayPreview() {
  async function loop() {
    try {
      await capture();
    } catch (err) {
      logger.warn('Replay preview capture failed', { error: err.message });
    }
    setTimeout(loop, getReplayDurationMs() / PREVIEW_FRAMES);
  }
  // Start after the remaining services have loaded.
  setTimeout(loop, 1000);

  io.on('connection', (socket) => {
    // Each message replaces the previous selection; an empty list stops the updates.
    socket.on('replayPreview:watch', (payload, cb) => {
      const requested = Array.isArray(payload?.keys) ? payload.keys.slice(0, MAX_WATCHED_SOURCES).map(String) : [];
      if (requested.length) keysBySocket.set(socket.id, new Set(requested));
      else keysBySocket.delete(socket.id);
      if (typeof cb !== 'function') return;
      const allowed = getAllowedKeys(socket);
      cb({ now: Date.now(), frames: requested.filter((key) => allowed.has(key)).flatMap((key) => framesByKey.get(key) || []) });
    });
    socket.on('disconnect', () => keysBySocket.delete(socket.id));
  });
}

module.exports = { startReplayPreview };
