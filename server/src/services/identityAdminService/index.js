// Identity Admin Service
// Purpose: Exposes lockdown admin socket operations for inspecting and editing the central identity database.
// Scope: Owns transport-level authorization and delegates every database mutation to identityService.
const io = require('../../globals/io');
const logger = require('../../globals/logger').child('identityAdminService');
const { getRole } = require('../roleService');
const {
  listUserSummariesForAdmin,
  getUserForAdmin,
  addUserSignal,
  removeUserSignal,
  setUserPermission,
  listRegisteredPermissions,
  setFeatureState,
  deleteFeatureState,
} = require('../identityService');

const MAX_FEATURE_STATE_JSON_BYTES = 64 * 1024;

function isLockdownAdminSocket(socket) {
  const role = getRole(socket);
  return role === 'lockdown';
}

function requireLockdownAdmin(socket) {
  if (!isLockdownAdminSocket(socket)) {
    throw new Error('Lockdown admin required.');
  }
}

function normalizeFeaturePayload(namespace, value) {
  const ns = String(namespace || '').trim();
  if (!ns) throw new Error('Feature namespace required.');
  if (!/^[a-zA-Z0-9_.:-]{1,80}$/.test(ns)) {
    throw new Error('Feature namespace contains invalid characters.');
  }

  /*
    Feature state is intentionally JSON-shaped. Strings are not accepted as the
    stored value because they make the admin editor ambiguous: a textarea JSON
    string should represent a real JSON object/array, not an escaped blob.
  */
  if (!value || typeof value !== 'object') {
    throw new Error('Feature state must be a JSON object or array.');
  }
  const encoded = JSON.stringify(value);
  if (Buffer.byteLength(encoded, 'utf8') > MAX_FEATURE_STATE_JSON_BYTES) {
    throw new Error('Feature state is too large.');
  }
  return { namespace: ns, value };
}

function ackHandler(socket, eventName, handler) {
  socket.on(eventName, (payload = {}, cb = () => {}) => {
    try {
      requireLockdownAdmin(socket);
      cb({ success: true, ...handler(payload || {}) });
    } catch (err) {
      logger.warn('Identity admin request failed', {
        eventName,
        socketId: socket.id,
        role: getRole(socket),
        error: err.message,
      });
      cb({ error: err.message });
    }
  });
}

io.on('connection', (socket) => {
  registerAccessHandlers(socket);
  ackHandler(socket, 'identityAdmin:listUsers', ({ query, filter }) => {
    const result = listUserSummariesForAdmin({ query, filter });
    return {
      ...result,
      permissions: listRegisteredPermissions(),
    };
  });

  ackHandler(socket, 'identityAdmin:listPermissions', () => ({
    permissions: listRegisteredPermissions(),
  }));

  ackHandler(socket, 'identityAdmin:getUser', ({ userId }) => {
    const user = getUserForAdmin(userId);
    if (!user) throw new Error('User not found.');
    return { user };
  });

  ackHandler(socket, 'identityAdmin:addSignal', ({ userId, type, value }) => ({
    user: addUserSignal(userId, type, value),
  }));

  ackHandler(socket, 'identityAdmin:removeSignal', ({ userId, type, value }) => ({
    user: removeUserSignal(userId, type, value),
  }));

  ackHandler(socket, 'identityAdmin:updateFeatureState', ({ userId, namespace, value }) => {
    const normalized = normalizeFeaturePayload(namespace, value);
    setFeatureState(userId, normalized.namespace, normalized.value);
    return { user: getUserForAdmin(userId) };
  });

  ackHandler(socket, 'identityAdmin:deleteFeatureState', ({ userId, namespace }) => ({
    user: deleteFeatureState(userId, namespace),
  }));
});

module.exports = {
  isLockdownAdminSocket,
};

const access = require('../identityService');
const { isAdmin } = require('../roleService');

function registerAccessHandlers(socket) {
  function handle(event, adminOnly, action) {
    socket.on(event, (payload = {}, reply = () => {}) => {
      try {
        if (adminOnly && !isAdmin(socket)) throw new Error('Administrator required');
        reply({ success: true, ...action(payload) });
      } catch (error) { reply({ error: error.message }); }
    });
  }
  handle('access:request', false, ({ key }) => {
    access.requestAccess(access.getUserIdForSocket(socket), key);
  });
  handle('access:admin', true, ({ query = '', userId }) => {
    const pattern = '%' + String(query).slice(0, 200) + '%';
    const users = isLockdownAdminSocket(socket) ? [] : access.getDb().prepare(`SELECT id,
      (SELECT nickname FROM user_nicknames WHERE user_id=users.id ORDER BY last_seen_at DESC LIMIT 1) AS nickname
      FROM users WHERE id LIKE ? OR EXISTS (SELECT 1 FROM user_nicknames WHERE user_id=users.id AND nickname LIKE ?)
      ORDER BY last_seen_at DESC LIMIT 101`).all(pattern, pattern);
    const requests = access.getDb().prepare(`SELECT user_id AS userId,key,
      (SELECT nickname FROM user_nicknames WHERE user_id=r.user_id ORDER BY last_seen_at DESC LIMIT 1) AS nickname
      FROM access_requests r WHERE status='pending'`).all();
    const list = isLockdownAdminSocket(socket) ? listUserSummariesForAdmin({ query }) : { users: users.slice(0, 100), truncated: users.length > 100 };
    const selected = userId ? access.getDb().prepare('SELECT nickname FROM user_nicknames WHERE user_id=? ORDER BY last_seen_at DESC LIMIT 1').get(userId) : null;
    const permissions = access.getAccess(userId);
    return { ...list, selected, requests: requests.filter(r => permissions.some(p => p.key === r.key)), permissions };
  });
  handle('access:reset', true, ({ userId }) => access.resetUserPermissions(userId));
  handle('access:set', true, ({ userId, key, enabled }) => { setUserPermission(userId, key, { enabled }); });
  handle('access:default', true, ({ key, enabled }) => { access.setAccessDefault(key, enabled); });
  handle('access:approve', true, ({ userId, key }) => { setUserPermission(userId, key, { enabled: true, approveRequest: true }); });
  handle('access:decline', true, ({ userId, key }) => { access.declineAccess(userId, key); });
}

// Refresh open admin views when another administrator or a requester changes access.
access.identityEvents.on('change', ({ reason }) => {
  if (!['access', 'access_default', 'request'].includes(reason)) return;
  for (const socket of io.sockets.sockets.values()) {
    if (isAdmin(socket)) socket.emit('access:changed');
  }
});
