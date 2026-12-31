// Identity Users
// Purpose: Matches identity signals to one canonical user and keeps those records current.
// Scope: Owns user creation, merging, lookup, and the identity attached to a live socket.
const { getSocketIp, normalizeIp } = require('../../helpers/ipResolver');
const { getUserPermissions } = require('./access');
const { decodeJson, encodeJson, getDb } = require('./database');
const identityEvents = require('./events');
const {
  sanitizeNickname, normalizeCookieUserId, isValidCookieUserId, generateCookieUserId,
  normalizeFingerprintId, isValidFingerprintId, generateUserId,
} = require('./signals');

function getKnownIp(socket) {
  return normalizeIp(getSocketIp(socket));
}

function createUser(conn = getDb(), ts = Date.now()) {
  const id = generateUserId();
  conn.prepare('insert into users (id, created_at, updated_at, last_seen_at) values (?, ?, ?, ?)').run(id, ts, ts, ts);
  conn.prepare('insert into user_status (user_id) values (?)').run(id);
  return id;
}

function ensureUserStatus(conn, userId) {
  conn.prepare('insert or ignore into user_status (user_id) values (?)').run(userId);
}

function findUserIdByCookie(conn, cookieUserId) {
  const key = normalizeCookieUserId(cookieUserId);
  if (!key) return null;
  return conn.prepare('select user_id from user_cookie_ids where cookie_user_id = ?').get(key)?.user_id || null;
}

function findUserIdByFingerprint(conn, fingerprintId) {
  const key = normalizeFingerprintId(fingerprintId);
  if (!key) return null;
  return conn.prepare('select user_id from user_fingerprint_ids where fingerprint_id = ?').get(key)?.user_id || null;
}

function mergeUsers(conn, targetUserId, sourceUserId) {
  if (!targetUserId || !sourceUserId || targetUserId === sourceUserId) return targetUserId || sourceUserId || null;
  const ts = Date.now();

  /*
    Identity equality is deliberately global: if two strong signals point at
    different users, those records represent the same person and must converge.
    Child tables are moved to the chosen target before the source row is deleted.
  */
  conn.prepare('update or ignore user_cookie_ids set user_id = ? where user_id = ?').run(targetUserId, sourceUserId);
  conn.prepare('delete from user_cookie_ids where user_id = ?').run(sourceUserId);
  conn.prepare('update or ignore user_fingerprint_ids set user_id = ? where user_id = ?').run(targetUserId, sourceUserId);
  conn.prepare('delete from user_fingerprint_ids where user_id = ?').run(sourceUserId);
  conn.prepare('update or ignore user_nicknames set user_id = ? where user_id = ?').run(targetUserId, sourceUserId);
  conn.prepare('delete from user_nicknames where user_id = ?').run(sourceUserId);
  conn.prepare('update or ignore user_known_ips set user_id = ? where user_id = ?').run(targetUserId, sourceUserId);
  conn.prepare('delete from user_known_ips where user_id = ?').run(sourceUserId);
  conn.prepare('update verification_requests set user_id = ? where user_id = ?').run(targetUserId, sourceUserId);
  conn.prepare('update legacy_imports set user_id = ? where user_id = ?').run(targetUserId, sourceUserId);
  /*
    Permissions describe the person, not one browser signal. Merging identities
    therefore unions their grants before the source user is deleted; a conflict
    keeps the target row and its original audit metadata.
  */
  for (const table of ['access_users', 'access_requests']) {
    conn.prepare(`UPDATE OR IGNORE ${table} SET user_id = ? WHERE user_id = ?`).run(targetUserId, sourceUserId);
  }
  const sourceFeatures = conn.prepare('select namespace, data_json, created_at, updated_at from user_feature_state where user_id = ?').all(sourceUserId);
  sourceFeatures.forEach((feature) => {
    const existing = conn.prepare('select data_json, created_at from user_feature_state where user_id = ? and namespace = ?').get(targetUserId, feature.namespace);
    if (!existing) {
      conn.prepare(`
        insert into user_feature_state (user_id, namespace, data_json, created_at, updated_at)
        values (?, ?, ?, ?, ?)
      `).run(targetUserId, feature.namespace, feature.data_json, feature.created_at || ts, feature.updated_at || ts);
      return;
    }
    const merged = {
      ...(decodeJson(existing.data_json, {}) || {}),
      ...(decodeJson(feature.data_json, {}) || {}),
    };
    conn.prepare('update user_feature_state set data_json = ?, updated_at = ? where user_id = ? and namespace = ?')
      .run(encodeJson(merged), ts, targetUserId, feature.namespace);
  });

  conn.prepare('delete from user_feature_state where user_id = ?').run(sourceUserId);
  conn.prepare('delete from user_status where user_id = ?').run(sourceUserId);
  conn.prepare('delete from users where id = ?').run(sourceUserId);
  conn.prepare('update users set updated_at = ? where id = ?').run(ts, targetUserId);
  return targetUserId;
}

function resolveUserIdForIdentity(identity = {}, { create = true, conn = getDb() } = {}) {
  const cookieUserId = normalizeCookieUserId(identity.cookieUserId);
  const fingerprintId = normalizeFingerprintId(identity.fingerprintId);
  const cookieUser = cookieUserId ? findUserIdByCookie(conn, cookieUserId) : null;
  const fingerprintUser = fingerprintId ? findUserIdByFingerprint(conn, fingerprintId) : null;

  if (cookieUser && fingerprintUser) {
    return cookieUser === fingerprintUser ? cookieUser : mergeUsers(conn, cookieUser, fingerprintUser);
  }
  if (cookieUser || fingerprintUser) return cookieUser || fingerprintUser;
  return create ? createUser(conn) : null;
}

function attachIdentitySignals(userId, identity = {}, { conn = getDb(), ts = Date.now() } = {}) {
  if (!userId) return null;
  ensureUserStatus(conn, userId);

  const cookieUserId = normalizeCookieUserId(identity.cookieUserId);
  if (cookieUserId && isValidCookieUserId(cookieUserId)) {
    conn.prepare(`
      insert into user_cookie_ids (cookie_user_id, user_id, created_at, last_seen_at)
      values (?, ?, ?, ?)
      on conflict(cookie_user_id) do update set user_id = excluded.user_id, last_seen_at = excluded.last_seen_at
    `).run(cookieUserId, userId, ts, ts);
  }

  const fingerprintId = normalizeFingerprintId(identity.fingerprintId);
  if (fingerprintId && isValidFingerprintId(fingerprintId)) {
    conn.prepare(`
      insert into user_fingerprint_ids (fingerprint_id, user_id, created_at, last_seen_at)
      values (?, ?, ?, ?)
      on conflict(fingerprint_id) do update set user_id = excluded.user_id, last_seen_at = excluded.last_seen_at
    `).run(fingerprintId, userId, ts, ts);
  }

  const nickname = sanitizeNickname(identity.nickname);
  if (nickname) {
    conn.prepare(`
      insert into user_nicknames (user_id, nickname, first_seen_at, last_seen_at)
      values (?, ?, ?, ?)
      on conflict(user_id, nickname) do update set last_seen_at = excluded.last_seen_at
    `).run(userId, nickname, ts, ts);
  }

  const ip = normalizeIp(identity.ip);
  if (ip) {
    conn.prepare(`
      insert into user_known_ips (user_id, ip, first_seen_at, last_seen_at)
      values (?, ?, ?, ?)
      on conflict(user_id, ip) do update set last_seen_at = excluded.last_seen_at
    `).run(userId, ip, ts, ts);
  }

  conn.prepare('update users set updated_at = ?, last_seen_at = ? where id = ?').run(ts, ts, userId);
  return getUserById(userId, { conn });
}

function setSocketIdentityState(socket, user, identity = {}) {
  if (!socket || !user) return;
  socket.data = socket.data || {};
  socket.data.userId = user.id;
  delete socket.data.accessCatalog;
  socket.data.cookieUserId = normalizeCookieUserId(identity.cookieUserId) || user.cookieUserIds[0] || '';
  socket.data.fingerprintId = normalizeFingerprintId(identity.fingerprintId) || user.fingerprintIds[0] || '';

}

function identifySocket(socket, payload = {}) {
  if (!socket) throw new Error('Socket required');
  const conn = getDb();
  const ts = Date.now();
  socket.data = socket.data || {};
  const previousUserId = socket.data.userId;

  let cookieUserId = normalizeCookieUserId(payload.cookieUserId || socket.data.cookieUserId);
  if (cookieUserId && !isValidCookieUserId(cookieUserId)) {
    throw new Error('Invalid identity key format.');
  }
  if (!cookieUserId) cookieUserId = generateCookieUserId();

  const fingerprintId = normalizeFingerprintId(payload.fingerprintId || socket.data.fingerprintId);
  if (fingerprintId && !isValidFingerprintId(fingerprintId)) {
    throw new Error('Invalid fingerprint format.');
  }

  const identity = {
    cookieUserId,
    fingerprintId,
    nickname: sanitizeNickname(payload.nickname || socket.data.nickname),
    ip: getKnownIp(socket),
  };

  const user = conn.transaction(() => {
    const userId = resolveUserIdForIdentity(identity, { create: true, conn });
    return attachIdentitySignals(userId, identity, { conn, ts });
  })();

  setSocketIdentityState(socket, user, identity);
  identityEvents.emit('change', { reason: 'identify', socketId: socket.id, userId: user.id, previousUserId });
  return {
    user,
    userId: user.id,
    cookieUserId,
    fingerprintId: fingerprintId || null,
  };
}

function getRows(conn, sql, params = []) {
  return conn.prepare(sql).all(...params);
}

function getUserById(userId, { conn = getDb(), includeFeatures = true } = {}) {
  const id = String(userId || '').trim();
  if (!id) return null;
  const row = conn.prepare('select * from users where id = ?').get(id);
  if (!row) return null;
  const features = {};
  if (includeFeatures) {
    getRows(conn, 'select namespace, data_json from user_feature_state where user_id = ?', [id]).forEach((feature) => {
      features[feature.namespace] = decodeJson(feature.data_json, {});
    });
  }
  const nicknames = getRows(conn, 'select nickname from user_nicknames where user_id = ? order by last_seen_at desc', [id])
    .map((entry) => entry.nickname);
  const knownIps = getRows(conn, 'select ip from user_known_ips where user_id = ? order by last_seen_at desc', [id])
    .map((entry) => entry.ip);
  return {
    id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastSeenAt: row.last_seen_at,
    cookieUserIds: getRows(conn, 'select cookie_user_id from user_cookie_ids where user_id = ? order by last_seen_at desc', [id])
      .map((entry) => entry.cookie_user_id),
    fingerprintIds: getRows(conn, 'select fingerprint_id from user_fingerprint_ids where user_id = ? order by last_seen_at desc', [id])
      .map((entry) => entry.fingerprint_id),
    nicknames,
    knownIps,
    nickname: nicknames[0] || null,
    knownIp: knownIps[0] || null,
    permissions: getUserPermissions(id, { conn }),
    features,
  };
}

function getUserIdForSocket(socket) {
  return socket?.data?.userId || null;
}

function getUserForSocket(socket) {
  if (!socket?.data?.userId) return null;
  return getUserById(socket.data.userId);
}

function getIdentitySummary(socket) {
  const user = getUserForSocket(socket);
  const data = socket?.data || {};
  return {
    userId: user?.id || data.userId || null,
    cookieUserId: normalizeCookieUserId(data.cookieUserId) || user?.cookieUserIds?.[0] || null,
    fingerprintId: normalizeFingerprintId(data.fingerprintId) || user?.fingerprintIds?.[0] || null,
    nickname: user?.nickname || null,
    overseerEnabled: typeof data.overseerEnabled === 'boolean' ? data.overseerEnabled : true,
  };
}

module.exports = {
  findUserIdByCookie,
  findUserIdByFingerprint,
  mergeUsers,
  resolveUserIdForIdentity,
  attachIdentitySignals,
  identifySocket,
  getUserById,
  getUserIdForSocket,
  getIdentitySummary,
};
