// Identity Service
// Purpose: Owns canonical user identity, strong identity signals, and per-user feature state.
// Scope: Keeps all user matching and identity persistence behind one API so other services never
// need to know whether a user was recognized by portable key, fingerprint, or a future signal.
const access = require('./access');
const admin = require('./admin');
const { backupDatabase, getDb } = require('./database');
const identityEvents = require('./events');
const { listRegisteredPermissions } = require('./permissions');
const { normalizeCookieUserId, sanitizeNickname } = require('./signals');
const {
  getIdentitySummary, getUserById, getUserIdForSocket, identifySocket, resolveUserIdForIdentity,
} = require('./users');

// User records include their permissions, so access.js cannot load users itself without a cycle.
function setUserPermission(userId, permissionKey, change) {
  access.setUserPermission(userId, permissionKey, change);
  return getUserById(userId);
}

module.exports = {
  ...access,
  ...admin,
  setUserPermission,
  identityEvents,
  getDb,
  backupDatabase,
  sanitizeNickname,
  normalizeCookieUserId,
  identifySocket,
  resolveUserIdForIdentity,
  getUserById,
  getUserIdForSocket,
  getIdentitySummary,
  listRegisteredPermissions,
};
