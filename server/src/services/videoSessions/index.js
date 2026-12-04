// video Sessions
// Purpose: Defines the video Sessions module and the helpers/state used by this service unit.
// Scope: Keeps runtime behavior unchanged while isolating responsibilities into a clear module boundary.
const mediaReaders = require('../networkHealth/mediaReaders');
const { v4: uuidv4 } = require('uuid');
const io = require('../../globals/io');

const sessions = new Map(); // sessionId -> { socketId, sourceType, sourceId }
const socketSessions = new Map(); // socketId -> Set(sessionId)

function validateSource(source = {}) {
  const { type, id } = source;
  if (!type || !id) {
    throw new Error('Invalid video source');
  }
  return { type, id };
}

function createSession(socket, source) {
  const { type, id } = validateSource(source);
  const sessionId = uuidv4();
  sessions.set(sessionId, { socketId: socket.id, sourceType: type, sourceId: id });
  if (!socketSessions.has(socket.id)) {
    socketSessions.set(socket.id, new Set());
  }
  socketSessions.get(socket.id).add(sessionId);
  return sessionId;
}

function getSession(sessionId) {
  return sessions.get(sessionId);
}

function revokeSession(sessionId, closeReaders = true) {
  const info = sessions.get(sessionId);
  if (!info) return;
  mediaReaders.release(info, closeReaders);
  sessions.delete(sessionId);
  const bucket = socketSessions.get(info.socketId);
  if (bucket) {
    bucket.delete(sessionId);
    if (bucket.size === 0) {
      socketSessions.delete(info.socketId);
    }
  }
}

function revokeBySocket(socketId, closeReaders = true) {
  const bucket = socketSessions.get(socketId);
  if (!bucket) return;
  for (const sessionId of bucket) {
    revokeSession(sessionId, closeReaders);
  }
  socketSessions.delete(socketId);
}

function revokeWhere(predicate) {
  for (const [sessionId, info] of Array.from(sessions.entries())) {
    if (predicate(info)) {
      revokeSession(sessionId);
    }
  }
}

io.on('connection', (socket) => {
  socket.on('disconnect', reason => {
    const exited = Date.now() - (socket.data.networkExitAt || 0) < 20000;
    const planned = exited || socket.data.plannedTransportClose || reason === 'client namespace disconnect';
    revokeBySocket(socket.id, Boolean(planned));
  });
});

module.exports = {
  createSession,
  getSession,
  revokeSession,
  revokeBySocket,
  revokeWhere,
};
