const EventEmitter = require('events');
const io = require('../../globals/io');
const logger = require('../../globals/logger').child('verificationService');
const { getNickname, setNickname } = require('../nicknameService');
const { roleEvents } = require('../roleService');
const {
  canUse, identityEvents, identifySocket: identifyCanonicalSocket,
  getUserIdForSocket, getIdentitySummary, sanitizeNickname,
} = require('../identityService');

const { restrictedSiteBlocked } = require('../modeManager');
const verificationEvents = new EventEmitter();
const DUPLICATE_IDENTITY_DISCONNECT_DELAY_MS = 250;
const DETERRED_DISCONNECT_DELAY_MS = 250;

/*
  Deterrence is intentionally enforced at the socket boundary instead of being
  repeated in every feature service. A deterred browser still needs the small
  identity/authentication surface that lets it reconnect, retain a chat name,
  and let a real administrator log in. Everything else is limited to ordinary
  text chat and its non-mutating typing indicator.

  Keeping this list exact is important: newly added socket capabilities are
  denied by default, so a future feature cannot accidentally become an escape
  hatch merely because its service forgot a deterrence check.
*/
const DETERRED_ALLOWED_SOCKET_EVENTS = new Set([
  'auth:login',
  'auth:logout',
  'session:identify',
  'nickname:set',
  'chat:send',
  'chat:typing',
]);

function emitChange(reason, payload = {}) {
  verificationEvents.emit('change', { reason, ...payload });
}

function installDeterredSocketGuard(socket) {
  socket.use(([eventName, ...eventArgs], next) => {
    const gateEvent = DETERRED_ALLOWED_SOCKET_EVENTS.has(eventName);
    const restrictedEvent = eventName === 'session:resync' ||
      (eventName === 'access:request' && eventArgs[0]?.key === 'site.restricted-access');
    if (gateEvent || (!socket.data.isDeterred && (!restrictedSiteBlocked(socket) || restrictedEvent))) {
      next();
      return;
    }

    /*
      Socket.IO does not automatically acknowledge a packet that middleware
      declines. Reply through the packet's acknowledgement callback when one
      exists so browser promises settle normally instead of hanging forever.
      We deliberately do not call next() after the reply because doing so would
      deliver the denied packet to its feature handler.
    */
    const acknowledgement = eventArgs[eventArgs.length - 1];
    if (typeof acknowledgement === 'function') {
      acknowledgement({ error: 'Not authorized' });
    }
    logger.info('Blocked socket event at site access gate', {
      socketId: socket.id,
      eventName,
    });
  });
}

function refreshSocketIdentityFlags(socket) {
  if (socket?.data) delete socket.data.accessCatalog;
  const userId = getUserIdForSocket(socket);
  if (!userId) return;

  socket.data.isDeterred = !canUse(socket, 'site.access');
  socket.data.deterredRecordId = socket.data.isDeterred ? userId : null;
  socket.data.isMuted = !canUse(socket, 'chat.send');
}

function identifySocket(socket, payload = {}) {
  if (!socket) throw new Error('Socket required');

  socket.data = socket.data || {};
  const incomingNickname = sanitizeNickname(payload.nickname);
  if (incomingNickname) {
    try {
      if (incomingNickname !== getNickname(socket)) {
        setNickname(socket, incomingNickname);
      }
      socket.data = socket.data || {};
      socket.data.nickname = incomingNickname;
    } catch (err) {
      logger.warn('Failed to set nickname from identify', err.message);
    }
  }

  if (Object.prototype.hasOwnProperty.call(payload, 'overseerEnabled')) {
    socket.data = socket.data || {};
    socket.data.overseerEnabled = Boolean(payload.overseerEnabled);
  } else if (typeof socket?.data?.overseerEnabled !== 'boolean') {
    socket.data = socket.data || {};
    socket.data.overseerEnabled = true;
  }

  /*
    Spectator-style pages carry identity too, but only the driver and PTZ surfaces
    participate in duplicate-driver enforcement. This flag remains on the
    socket because it is connection-specific, not person-specific.
  */
  socket.data.identitySurface = ['driver', 'ptz'].includes(payload.identitySurface) ? payload.identitySurface : 'passive';

  const result = identifyCanonicalSocket(socket, {
    ...payload,
    nickname: incomingNickname || getNickname(socket) || '',
  });
  refreshSocketIdentityFlags(socket);
  enforceSingleDriverSocketPerIdentity(socket);
  emitChange('identify', { socketId: socket.id, userId: result.userId });

  return {
    cookieUserId: result.cookieUserId,
    fingerprintId: result.fingerprintId,
    userId: result.userId,
    overseerEnabled: Boolean(socket.data.overseerEnabled),
    isDeterred: Boolean(socket.data.isDeterred),
    identifiedAt: Date.now(),
  };
}

function emitDuplicateIdentityAndDisconnect(socket, payload = {}) {
  if (!socket?.id || socket.disconnected) return;
  socket.emit('session:duplicateIdentity', {
    reason: 'duplicate_identity',
    message: 'This driver session is already active in another tab.',
    ...payload,
  });
  setTimeout(() => {
    if (!socket.disconnected) {
      socket.disconnect(true);
    }
  }, DUPLICATE_IDENTITY_DISCONNECT_DELAY_MS);
}

function enforceSingleDriverSocketPerIdentity(currentSocket) {
  const currentUserId = getUserIdForSocket(currentSocket);
  const enforceForCurrentSocket = !canUse(currentSocket, 'session.multiple-driver-tabs');
  if (
    !currentSocket?.id ||
    !currentUserId ||
    !['driver', 'ptz'].includes(currentSocket.data?.identitySurface) ||
    !enforceForCurrentSocket
  ) {
    return;
  }

  const duplicates = Array.from(io.sockets.sockets.values()).filter((candidate) => {
    if (!candidate?.id || candidate.id === currentSocket.id || candidate.disconnected) return false;
    if (!['driver', 'ptz'].includes(candidate?.data?.identitySurface)) return false;
    return getUserIdForSocket(candidate) === currentUserId;
  });

  if (!duplicates.length) return;
  const exemptDuplicate = duplicates.find(candidate => canUse(candidate, 'session.multiple-driver-tabs'));
  if (exemptDuplicate) {
    logger.info('Disconnecting driver socket because its user is already active on an exempt socket', {
      socketId: currentSocket.id,
      retainedSocketId: exemptDuplicate.id,
      userId: currentUserId,
    });
    emitDuplicateIdentityAndDisconnect(currentSocket, { retainedSocketId: exemptDuplicate.id });
    return;
  }

  duplicates.forEach((duplicate) => {
    logger.info('Disconnecting older duplicate driver socket', {
      socketId: duplicate.id,
      retainedSocketId: currentSocket.id,
      userId: currentUserId,
    });
    emitDuplicateIdentityAndDisconnect(duplicate, { retainedSocketId: currentSocket.id });
  });
}

function getModerationStateForSocket(socket) {
  return {
    isDeterred: Boolean(socket?.data?.isDeterred),
    isMuted: Boolean(socket?.data?.isMuted),
    recordId: socket?.data?.deterredRecordId || null,
  };
}

// On revocation keep one driver tab per identity, including when a default changes.
function recheckDriverTabs(userId) {
  const latest = new Map();
  for (const socket of io.sockets.sockets.values()) {
    if (!['driver','ptz'].includes(socket.data.identitySurface)) continue;
    if (!userId || socket.data.userId === userId) latest.set(socket.data.userId, socket);
  }
  for (const socket of latest.values()) enforceSingleDriverSocketPerIdentity(socket);
}

function refreshSocketsForUser(userId) {
  io.sockets.sockets.forEach((socket) => {
    if (getUserIdForSocket(socket) !== userId) return;
    refreshSocketIdentityFlags(socket);
    emitChange('user_refresh', { socketId: socket.id, userId });
  });
}

/*
  Namespace middleware completes before Socket.IO emits `connection` to any
  service. Attaching canonical identity here guarantees that authorization,
  session construction, queues, chat, and media handlers never observe the old
  intermediate state where a transport existed but session:identify had not
  arrived yet. Missing keys remain valid: the canonical service creates the
  first portable key and exposes it through the initial session sync.
*/
io.use((socket, next) => {
  try {
    socket.data = socket.data || {};
    socket.data.connectedAt = Date.now();
    identifySocket(socket, socket.handshake?.auth || {});
    next();
  } catch (err) {
    logger.warn('Rejected socket with invalid handshake identity', {
      socketId: socket.id,
      error: err.message,
    });
    next(new Error(err.message));
  }
});

io.on('connection', (socket) => {
  installDeterredSocketGuard(socket);
  /*
    Duplicate-driver enforcement emits a normal socket event before disconnecting
    the losing tab, so it runs after middleware admits the namespace connection.
    Identity itself is already present before this point.
  */
  enforceSingleDriverSocketPerIdentity(socket);

  socket.on('session:identify', (payload = {}, cb = () => {}) => {
    try {
      const result = identifySocket(socket, payload || {});
      cb({ success: true, ...result });
    } catch (err) {
      cb({ error: err.message });
    }
  });


});

roleEvents.on('change', ({ socket }) => {
  if (!socket) return;
  try {
    refreshSocketIdentityFlags(socket);
    emitChange('role_change', { socketId: socket.id, userId: getUserIdForSocket(socket) });
  } catch (err) {
    logger.warn('Failed to refresh permissions on role change', err.message);
  }
});

identityEvents.on('change', ({ userId, reason, previousUserId, permissionKey } = {}) => {
  if (permissionKey === 'session.multiple-driver-tabs') recheckDriverTabs(userId);
  if (reason === 'access_default') {
    for (const socket of io.sockets.sockets.values()) {
      refreshSocketIdentityFlags(socket);
      emitChange('access_default', { socketId: socket.id });
      if (permissionKey === 'site.access' && socket.data.isDeterred) socket.conn.close();
      if (permissionKey === 'spectator.external-access' && socket.data.role === 'spectator' && !require('../authService').canBecomeSpectator(socket)) socket.conn.close();
    }
    return;
  }
  if (!userId) return;
  // A live identify on the same account already refreshes and notifies
  // that socket through identifySocket. It does not change other sessions.
  if (reason === 'identify' && userId === previousUserId) return;
  refreshSocketsForUser(userId);
  if (reason === 'access' && permissionKey === 'spectator.external-access') {
    for (const socket of io.sockets.sockets.values()) {
      if (socket.data.userId === userId && socket.data.role === 'spectator' && !require('../authService').canBecomeSpectator(socket)) socket.conn.close();
    }
  }

  if (reason === 'access' && permissionKey === 'site.access') {
    io.sockets.sockets.forEach((socket) => {
      if (getUserIdForSocket(socket) !== userId || !socket.data?.isDeterred) return;

      /*
        A user can be deterred while already driving or consuming media. One
        normal disconnect lets the established rover, PTZ, video, and snapshot
        services perform their own cleanup without coupling moderation to each
        subsystem. The browser may reconnect immediately; identification then
        restores the deterred flag and the guard above leaves chat available.
      */
      setTimeout(() => {
        if (!socket.disconnected && socket.data?.isDeterred) {
          /*
            Close the underlying transport rather than issuing Socket.IO's
            explicit server-disconnect packet. A server-disconnect disables
            automatic reconnection in the browser, while a transport close
            runs the same disconnect cleanup and then lets the normal client
            reconnect path restore its chat-only session.
          */
          socket.data.plannedTransportClose = true;
          socket.conn.close();
        }
      }, DETERRED_DISCONNECT_DELAY_MS);
    });
  }
  emitChange('identity_change', { userId, reason });
});

module.exports = {
  identifySocket,
  isTextChatOnly: socket => Boolean(socket?.data?.isDeterred) || restrictedSiteBlocked(socket),
  isDeterred: (socket) => Boolean(socket?.data?.isDeterred),
  isMuted: (socket) => Boolean(socket?.data?.isMuted),
  getModerationStateForSocket,
  getIdentitySummary,
  verificationEvents,
};
