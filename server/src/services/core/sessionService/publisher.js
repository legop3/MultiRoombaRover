// Sends session snapshots, and only the changed parts once a browser has a snapshot.
const io = require('../../../globals/io');
const logger = require('../../../globals/logger').child('sessionService');
const { buildSession } = require('./buildSession');
const { createSessionPatch } = require('./patch');

const publishedSessions = new WeakMap();

function syncSocket(socket, forceSnapshot = false) {
  if (!socket?.connected) return;
  const serialized = JSON.stringify(buildSession(socket));
  const snapshot = JSON.parse(serialized);
  const previous = publishedSessions.get(socket);
  const revision = (previous?.revision ?? 0) + 1;

  if (previous && !forceSnapshot) {
    const operations = createSessionPatch(previous.snapshot, snapshot);
    if (!operations.length) return;
    const patch = { revision, operations };
    if (Buffer.byteLength(JSON.stringify(patch)) < Buffer.byteLength(serialized)) {
      previous.snapshot = snapshot;
      previous.revision = revision;
      socket.emit('session:patch', patch);
      return;
    }
  }

  // Each full snapshot starts a fresh 4–6 minute interval for this socket.
  clearTimeout(previous?.timer);
  const timer = setTimeout(() => syncSocket(socket, true), 240_000 + Math.random() * 120_000);
  publishedSessions.set(socket, { snapshot, revision, timer });
  socket.emit('session:sync', snapshot, revision);
}

function syncAll() {
  logger.info('Broadcasting session sync to all sockets');
  io.sockets.sockets.forEach((socket) => syncSocket(socket));
}

function forgetSocket(socket) {
  clearTimeout(publishedSessions.get(socket)?.timer);
  publishedSessions.delete(socket);
}

// What the browser was last told, or undefined before its first snapshot.
function getPublishedSnapshot(socket) {
  return publishedSessions.get(socket)?.snapshot;
}

module.exports = { syncSocket, syncAll, forgetSocket, getPublishedSnapshot };
