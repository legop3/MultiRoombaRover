// Identity Access
// Purpose: Resolves, changes and requests user permissions.
// Scope: Combines registered defaults, administrator defaults and per-user overrides; feature services only ask canUse.
const { getDb } = require('./database');
const identityEvents = require('./events');
const { listRegisteredPermissions, requireRegisteredPermission } = require('./permissions');

// Sockets cache their permission list; any change here invalidates every cached copy.
let accessRevision = 0;

function getAccess(userId) {
  const conn = getDb();
  const defaults = new Map(conn.prepare('SELECT key, enabled FROM access_defaults').all().map(row => [row.key, Boolean(row.enabled)]));
  const overrides = new Map(conn.prepare('SELECT key, enabled FROM access_users WHERE user_id = ?').all(userId || '').map(row => [row.key, Boolean(row.enabled)]));
  const requests = new Map(conn.prepare('SELECT key, status FROM access_requests WHERE user_id = ?').all(userId || '').map(row => [row.key, row.status]));
  return listRegisteredPermissions().map(permission => {
    const { key } = permission;
    const defaultEnabled = defaults.get(key) ?? permission.defaultEnabled;
    const override = overrides.get(key) ?? null;
    return { ...permission, defaultEnabled, override, enabled: override ?? defaultEnabled, request: requests.get(key) || null };
  });
}

function setUserPermission(userId, permissionKey, { enabled, approveRequest = false } = {}) {
  const { key } = requireRegisteredPermission(permissionKey);
  if (typeof enabled !== 'boolean' && enabled !== null) throw new Error('Choose allow, deny, or default.');
  const conn = getDb();
  conn.transaction(() => {
    if (!conn.prepare('SELECT 1 FROM users WHERE id=?').get(userId)) throw new Error('User not found');
    if (approveRequest && !conn.prepare("SELECT 1 FROM access_requests WHERE user_id=? AND key=? AND status='pending'").get(userId, key)) {
      throw new Error('This request has already been resolved.');
    }
    if (enabled === null) conn.prepare('DELETE FROM access_users WHERE user_id = ? AND key = ?').run(userId, key);
    else conn.prepare('INSERT OR REPLACE INTO access_users VALUES (?, ?, ?)').run(userId, key, Number(enabled));
    if (hasUserPermission(userId, key)) conn.prepare("UPDATE access_requests SET status='approved' WHERE user_id=? AND key=? AND status='pending'").run(userId, key);
  })();
  accessRevision++;
  identityEvents.emit('change', { reason: 'access', userId, permissionKey: key });
}

function resetUserPermissions(userId) {
  const conn = getDb();
  const keys = conn.transaction(() => {
    const overrides = conn.prepare('DELETE FROM access_users WHERE user_id=? RETURNING key').all(userId);
    const approve = conn.prepare("UPDATE access_requests SET status='approved' WHERE user_id=? AND key=? AND status='pending'");
    for (const { key } of overrides) {
      if (hasUserPermission(userId, key)) approve.run(userId, key);
    }
    return overrides;
  })();
  accessRevision++;
  for (const { key } of keys) identityEvents.emit('change', { reason: 'access', userId, permissionKey: key });
}

function setAccessDefault(permissionKey, enabled) {
  const { key } = requireRegisteredPermission(permissionKey);
  if (typeof enabled !== 'boolean') throw new Error('Invalid default');
  const conn = getDb();
  conn.transaction(() => {
    conn.prepare('INSERT OR REPLACE INTO access_defaults VALUES (?, ?)').run(key, Number(enabled));
    if (enabled) conn.prepare(`UPDATE access_requests SET status='approved'
      WHERE key=? AND status='pending' AND NOT EXISTS (
        SELECT 1 FROM access_users WHERE access_users.user_id=access_requests.user_id AND access_users.key=access_requests.key AND enabled=0
      )`).run(key);
  })();
  accessRevision++;
  identityEvents.emit('change', { reason: 'access_default', permissionKey: key });
}

function requestAccess(userId, permissionKey) {
  const { key } = requireRegisteredPermission(permissionKey);
  if (!userId || hasUserPermission(userId, key)) throw new Error('Permission already available or identity missing');
  const result = getDb().prepare(`INSERT INTO access_requests (user_id, key, status) VALUES (?, ?, 'pending')
    ON CONFLICT(user_id, key) DO UPDATE SET status='pending' WHERE status <> 'pending'`).run(userId, key);
  if (!result.changes) return;
  accessRevision++;
  identityEvents.emit('change', { reason: 'request', userId });
}

function declineAccess(userId, permissionKey) {
  const { key } = requireRegisteredPermission(permissionKey);
  const result = getDb().prepare("UPDATE access_requests SET status='declined' WHERE user_id=? AND key=? AND status='pending'").run(userId, key);
  if (!result.changes) throw new Error('This request has already been resolved.');
  accessRevision++;
  identityEvents.emit('change', { reason: 'request', userId });
}

function getUserPermissions(userId) { return getAccess(userId).filter(permission => permission.enabled); }

function hasUserPermission(userId, permissionKey) {
  const { key, defaultEnabled } = requireRegisteredPermission(permissionKey);
  const row = getDb().prepare('SELECT COALESCE((SELECT enabled FROM access_users WHERE user_id=? AND key=?),(SELECT enabled FROM access_defaults WHERE key=?),?) AS enabled').get(userId || '',key,key,Number(defaultEnabled));
  return Boolean(row.enabled);
}

function getSocketAccess(socket) {
  const data = socket.data;
  if (!data.accessCatalog || data.accessRevision !== accessRevision) {
    data.accessCatalog = getAccess(data.userId);
    data.accessRevision = accessRevision;
  }
  return data.accessCatalog;
}

function canUse(socket, key) {
  if (require('../roleService').isAdmin(socket)) return true;
  return Boolean(socket?.data && getSocketAccess(socket).some(p => p.key === key && p.enabled));
}

function listUsersWithPermission(key) {
  const definition = requireRegisteredPermission(key);
  return getDb().prepare(`
    SELECT u.id,
      (SELECT nickname FROM user_nicknames WHERE user_id=u.id ORDER BY last_seen_at DESC LIMIT 1) AS nickname
    FROM users u LEFT JOIN access_users a ON a.user_id=u.id AND a.key=?
    LEFT JOIN access_defaults d ON d.key=?
    WHERE COALESCE(a.enabled, d.enabled, ?) = 1 ORDER BY u.last_seen_at DESC
  `).all(key, key, Number(definition.defaultEnabled));
}

module.exports = {
  getAccess,
  setUserPermission,
  resetUserPermissions,
  setAccessDefault,
  requestAccess,
  declineAccess,
  getUserPermissions,
  hasUserPermission,
  getSocketAccess,
  canUse,
  listUsersWithPermission,
};
