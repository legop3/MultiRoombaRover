// Snapshot Socket Gateway
// Purpose: Streams snapshot frames and status changes to the sockets that asked for them.
// Scope: Owns access checks, subscribe rate limits, per-socket throttling and fan-out for rover and room camera snapshots.
const io = require('../globals/io');
const { allowsSpectatorMedia } = require('../services/access/authService/spectatorMedia');
const { passesMode } = require('../services/access/modeManager');
const { verificationEvents } = require('../services/access/verificationService');

const SUBSCRIBE_LIMIT = 50;
const SUBSCRIBE_WINDOW_MS = 10000;

/**
 * @param {object} options
 * @param {string} options.prefix Socket event namespace, e.g. `roverSnapshot`.
 * @param {string} options.label Human-readable name used in errors and logs.
 * @param {string} options.idField Payload key accepted for a single source.
 * @param {EventEmitter} options.events Emits `frame` and `status` per source.
 * @param {(socket) => string[]} options.getVisibleIds Sources this socket may watch.
 * @param {() => number} options.getStreamIntervalMs Minimum gap between frames per socket.
 * @param {(id) => object} [options.getCachedState] When set, subscribers immediately receive the last frame.
 */
function registerSnapshotSocketGateway({ prefix, label, idField, logger, events, getVisibleIds, getStreamIntervalMs, getCachedState }) {
  const subscribers = new Map();
  const socketSubscriptions = new Map();
  const subscribeBuckets = new Map();
  const lastSentBySocket = new Map();

  function addSubscription(socketId, id) {
    if (!subscribers.has(id)) subscribers.set(id, new Set());
    subscribers.get(id).add(socketId);
    if (!socketSubscriptions.has(socketId)) socketSubscriptions.set(socketId, new Set());
    socketSubscriptions.get(socketId).add(id);
  }

  function removeSubscription(socketId, id) {
    const bucket = subscribers.get(id);
    if (bucket) {
      bucket.delete(socketId);
      if (bucket.size === 0) subscribers.delete(id);
    }
    const socketBucket = socketSubscriptions.get(socketId);
    if (socketBucket) {
      socketBucket.delete(id);
      if (socketBucket.size === 0) socketSubscriptions.delete(socketId);
    }
  }

  function removeAllSubscriptions(socketId) {
    socketSubscriptions.get(socketId)?.forEach((id) => removeSubscription(socketId, id));
  }

  function allowSubscribe(socketId) {
    const now = Date.now();
    let bucket = subscribeBuckets.get(socketId);
    if (!bucket || now - bucket.start >= SUBSCRIBE_WINDOW_MS) bucket = { start: now, count: 0 };
    bucket.count += 1;
    subscribeBuckets.set(socketId, bucket);
    return bucket.count <= SUBSCRIBE_LIMIT;
  }

  function requestedIds(payload) {
    if (Array.isArray(payload?.ids)) return payload.ids.map(String);
    const single = payload?.[idField] || payload?.id;
    return single ? [String(single)] : null;
  }

  function sendFrame(socket, id, ts, buffer) {
    socket.emit(`${prefix}:frame`, { id, ts }, buffer);
  }

  function sendStatus(socket, id, status) {
    socket.emit(`${prefix}:status`, { id, ...status });
  }

  function forEachSubscriber(id, callback) {
    subscribers.get(id)?.forEach((socketId) => {
      const socket = io.sockets.sockets.get(socketId);
      if (socket) callback(socket);
    });
  }

  verificationEvents.on('change', ({ socketId }) => {
    if (!socketSubscriptions.has(socketId)) return;
    const socket = io.sockets.sockets.get(socketId);
    if (socket && !allowsSpectatorMedia(socket)) removeAllSubscriptions(socketId);
  });

  events.on('frame', ({ id, buffer, ts }) => {
    if (!buffer) return;
    forEachSubscriber(id, (socket) => {
      let lastMap = lastSentBySocket.get(socket.id);
      if (!lastMap) {
        lastMap = new Map();
        lastSentBySocket.set(socket.id, lastMap);
      }
      const now = ts || Date.now();
      if (now - (lastMap.get(id) || 0) < getStreamIntervalMs()) return;
      lastMap.set(id, now);
      sendFrame(socket, id, ts, buffer);
    });
  });

  events.on('status', ({ id, error }) => {
    forEachSubscriber(id, (socket) => sendStatus(socket, id, { error: error || null }));
  });

  io.on('connection', (socket) => {
    socket.on(`${prefix}:subscribe`, (payload = {}, cb = () => {}) => {
      try {
        if (!allowSubscribe(socket.id)) return cb({ error: 'Rate limited' });
        if (!passesMode(socket) || !allowsSpectatorMedia(socket)) throw new Error(`Not authorized for ${label}`);
        const visibleIds = getVisibleIds(socket).map(String);
        const visible = new Set(visibleIds);
        const validIds = [...new Set(requestedIds(payload) || visibleIds)].filter((id) => visible.has(id));
        validIds.forEach((id) => {
          addSubscription(socket.id, id);
          if (!getCachedState) return;
          const state = getCachedState(id);
          if (state?.frame) sendFrame(socket, id, state.ts, state.frame);
          sendStatus(socket, id, { ts: state?.ts || null, error: state?.error || null });
        });
        cb({ ok: true, subscribed: validIds });
      } catch (err) {
        logger.warn('Snapshot subscribe failed', { socketId: socket.id, err: err.message });
        cb({ error: err.message });
      }
    });

    socket.on(`${prefix}:unsubscribe`, (payload = {}) => {
      (requestedIds(payload) || []).forEach((id) => removeSubscription(socket.id, id));
    });

    socket.on('disconnect', () => {
      removeAllSubscriptions(socket.id);
      subscribeBuckets.delete(socket.id);
      lastSentBySocket.delete(socket.id);
    });
  });
}

module.exports = { registerSnapshotSocketGateway };
