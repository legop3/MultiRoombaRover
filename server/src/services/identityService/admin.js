// Identity Administration
// Purpose: Lists, searches and edits stored users for administrators and operator commands.
// Scope: Owns admin-facing queries, manual signal edits, and per-user feature state edits.
const { normalizeIp } = require('../../helpers/ipResolver');
const { encodeJson, getDb } = require('./database');
const identityEvents = require('./events');
const { listRegisteredPermissions } = require('./permissions');
const {
  sanitizeNickname, normalizeCookieUserId, isValidCookieUserId,
  normalizeFingerprintId, isValidFingerprintId,
} = require('./signals');
const {
  attachIdentitySignals, findUserIdByCookie, findUserIdByFingerprint, getUserById, mergeUsers,
} = require('./users');

const ADMIN_USER_LIST_LIMIT = 100;

// The chat resolver needs identity signals only. Fetch them in one statement so
// a nickname lookup never loads every user's feature JSON and permission catalog.
function listUsersForAdmin() {
  const rows = getDb().prepare(`
    SELECT id,
      (SELECT json_group_array(nickname) FROM (SELECT nickname FROM user_nicknames WHERE user_id=u.id ORDER BY last_seen_at DESC)) AS nicknames,
      (SELECT json_group_array(cookie_user_id) FROM user_cookie_ids WHERE user_id=u.id) AS cookies,
      (SELECT json_group_array(fingerprint_id) FROM user_fingerprint_ids WHERE user_id=u.id) AS fingerprints,
      (SELECT json_group_array(ip) FROM user_known_ips WHERE user_id=u.id) AS ips
    FROM users u ORDER BY last_seen_at DESC
  `).all();
  return rows.map(row => {
    const nicknames = JSON.parse(row.nicknames);
    return { id: row.id, nickname: nicknames[0], nicknames, cookieUserIds: JSON.parse(row.cookies),
      fingerprintIds: JSON.parse(row.fingerprints), knownIps: JSON.parse(row.ips) };
  });
}

function listUserSummariesForAdmin({ query = '', filter = 'all' } = {}) {
  const conn = getDb();
  const normalizedQuery = String(query || '').trim().toLowerCase().slice(0, 200);
  const normalizedFilter = ['all', 'verified', 'deterred', 'muted', 'unverified'].includes(filter)
    ? filter
    : 'all';
  const conditions = [];
  const parameters = [];

  if (normalizedFilter === 'verified') conditions.push('coalesce(user_status.verified_enabled, 0) = 1');
  if (normalizedFilter === 'deterred') conditions.push('coalesce(user_status.deterrence_enabled, 0) = 1');
  if (normalizedFilter === 'muted') conditions.push('coalesce(user_status.muted_enabled, 0) = 1');
  if (normalizedFilter === 'unverified') conditions.push('coalesce(user_status.verified_enabled, 0) = 0');

  if (normalizedQuery) {
    const pattern = `%${normalizedQuery}%`;
    /*
      Search stays inside one bounded SQLite statement. EXISTS checks preserve
      lookup by any known identity signal without constructing every user's
      complete signal and feature-state record in JavaScript first.
    */
    const permissionKeys = listRegisteredPermissions().map(({ key }) => key);
    const permissionMatch = permissionKeys.length
      ? 'or exists (select 1 from user_permissions where user_id = users.id and lower(permission_key) like ? and permission_key in (select value from json_each(?)))'
      : '';
    conditions.push(`(
      lower(users.id) like ?
      or exists (select 1 from user_nicknames where user_id = users.id and lower(nickname) like ?)
      or exists (select 1 from user_cookie_ids where user_id = users.id and lower(cookie_user_id) like ?)
      or exists (select 1 from user_fingerprint_ids where user_id = users.id and lower(fingerprint_id) like ?)
      or exists (select 1 from user_known_ips where user_id = users.id and lower(ip) like ?)
      or exists (select 1 from user_feature_state where user_id = users.id and lower(namespace) like ?)
      ${permissionMatch}
    )`);
    parameters.push(pattern, pattern, pattern, pattern, pattern, pattern);
    if (permissionKeys.length) parameters.push(pattern, JSON.stringify(permissionKeys));
  }

  const where = conditions.length ? `where ${conditions.join(' and ')}` : '';
  /*
    The list needs only the newest visible signal and moderation flags. Full
    signal histories, permissions, and feature JSON remain available through
    getUserForAdmin after an administrator selects one of these summaries.
    Reading one extra row tells the UI whether it should ask for a narrower
    search without running a second full COUNT query.
  */
  const rows = conn.prepare(`
    select
      users.id,
      users.created_at,
      users.updated_at,
      users.last_seen_at,
      coalesce(user_status.verified_enabled, 0) as verified_enabled,
      coalesce(user_status.deterrence_enabled, 0) as deterrence_enabled,
      coalesce(user_status.muted_enabled, 0) as muted_enabled,
      (select nickname from user_nicknames where user_id = users.id order by last_seen_at desc limit 1) as nickname,
      (select cookie_user_id from user_cookie_ids where user_id = users.id order by last_seen_at desc limit 1) as cookie_user_id,
      (select fingerprint_id from user_fingerprint_ids where user_id = users.id order by last_seen_at desc limit 1) as fingerprint_id
    from users
    left join user_status on user_status.user_id = users.id
    ${where}
    order by coalesce(users.last_seen_at, users.updated_at, users.created_at) desc
    limit ?
  `).all(...parameters, ADMIN_USER_LIST_LIMIT + 1);

  return {
    truncated: rows.length > ADMIN_USER_LIST_LIMIT,
    users: rows.slice(0, ADMIN_USER_LIST_LIMIT).map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      lastSeenAt: row.last_seen_at,
      nickname: row.nickname || null,
      cookieUserIds: row.cookie_user_id ? [row.cookie_user_id] : [],
      fingerprintIds: row.fingerprint_id ? [row.fingerprint_id] : [],
      verified: { enabled: Boolean(row.verified_enabled) },
      deterrence: {
        enabled: Boolean(row.deterrence_enabled),
        muted: Boolean(row.muted_enabled),
      },
    })),
  };
}

function getUserForAdmin(userId) {
  const user = getUserById(userId, { includeFeatures: true });
  return user ? { ...user, featureNamespaces: Object.keys(user.features || {}).sort() } : null;
}

function normalizeAdminSignal(type, value) {
  const normalizedType = String(type || '').trim();
  if (normalizedType === 'cookieUserId') {
    const cookieUserId = normalizeCookieUserId(value);
    if (!isValidCookieUserId(cookieUserId)) throw new Error('Invalid cookie identity key.');
    return { type: normalizedType, value: cookieUserId };
  }
  if (normalizedType === 'fingerprintId') {
    const fingerprintId = normalizeFingerprintId(value);
    if (!isValidFingerprintId(fingerprintId)) throw new Error('Invalid fingerprint id.');
    return { type: normalizedType, value: fingerprintId };
  }
  if (normalizedType === 'nickname') {
    const nickname = sanitizeNickname(value);
    if (!nickname) throw new Error('Nickname required.');
    return { type: normalizedType, value: nickname };
  }
  if (normalizedType === 'knownIp') {
    const ip = normalizeIp(value);
    if (!ip) throw new Error('Valid IP required.');
    return { type: normalizedType, value: ip };
  }
  throw new Error('Unknown identity signal type.');
}

function addUserSignal(userId, type, value) {
  const id = String(userId || '').trim();
  const user = getUserById(id);
  if (!user) throw new Error('User not found.');
  const signal = normalizeAdminSignal(type, value);

  /*
    Adding a strong signal is allowed to merge users. If the new cookie key or
    fingerprint already belongs to another user, the same global equality rule
    applies here and the two records converge under the selected user id.
  */
  const conn = getDb();
  const nextUser = conn.transaction(() => {
    const matchedUserId =
      signal.type === 'cookieUserId'
        ? findUserIdByCookie(conn, signal.value)
        : signal.type === 'fingerprintId'
          ? findUserIdByFingerprint(conn, signal.value)
          : null;
    const targetUserId = matchedUserId && matchedUserId !== id ? mergeUsers(conn, id, matchedUserId) : id;
    const identity = {
      cookieUserId: signal.type === 'cookieUserId' ? signal.value : '',
      fingerprintId: signal.type === 'fingerprintId' ? signal.value : '',
      nickname: signal.type === 'nickname' ? signal.value : '',
      ip: signal.type === 'knownIp' ? signal.value : '',
    };
    return attachIdentitySignals(targetUserId, identity, { conn, ts: Date.now() });
  })();

  identityEvents.emit('change', { reason: 'admin_signal_add', userId: nextUser.id, signalType: signal.type });
  return getUserForAdmin(nextUser.id);
}

function removeUserSignal(userId, type, value) {
  const id = String(userId || '').trim();
  if (!getUserById(id)) throw new Error('User not found.');
  const signal = normalizeAdminSignal(type, value);
  const conn = getDb();

  /*
    Removing a signal only detaches that one identifier. The canonical user row
    remains because verification, deterrence, feature state, and legacy imports
    may still refer to it even if all strong signals are removed.
  */
  if (signal.type === 'cookieUserId') {
    conn.prepare('delete from user_cookie_ids where user_id = ? and cookie_user_id = ?').run(id, signal.value);
  } else if (signal.type === 'fingerprintId') {
    conn.prepare('delete from user_fingerprint_ids where user_id = ? and fingerprint_id = ?').run(id, signal.value);
  } else if (signal.type === 'nickname') {
    conn.prepare('delete from user_nicknames where user_id = ? and nickname = ?').run(id, signal.value);
  } else if (signal.type === 'knownIp') {
    conn.prepare('delete from user_known_ips where user_id = ? and ip = ?').run(id, signal.value);
  }

  conn.prepare('update users set updated_at = ? where id = ?').run(Date.now(), id);
  identityEvents.emit('change', { reason: 'admin_signal_remove', userId: id, signalType: signal.type });
  return getUserForAdmin(id);
}

function setFeatureState(userId, namespace, nextState) {
  const id = String(userId || '').trim();
  const ns = String(namespace || '').trim();
  if (!id || !ns) throw new Error('userId and namespace required');
  const ts = Date.now();
  getDb().prepare(`
    insert into user_feature_state (user_id, namespace, data_json, created_at, updated_at)
    values (?, ?, ?, ?, ?)
    on conflict(user_id, namespace) do update set data_json = excluded.data_json, updated_at = excluded.updated_at
  `).run(id, ns, encodeJson(nextState || {}), ts, ts);
  identityEvents.emit('change', { reason: 'feature_state', userId: id, namespace: ns });
  return nextState || {};
}

function deleteFeatureState(userId, namespace) {
  const id = String(userId || '').trim();
  const ns = String(namespace || '').trim();
  if (!id || !ns) throw new Error('userId and namespace required');
  getDb().prepare('delete from user_feature_state where user_id = ? and namespace = ?').run(id, ns);
  identityEvents.emit('change', { reason: 'feature_state_delete', userId: id, namespace: ns });
  return getUserForAdmin(id);
}

module.exports = {
  listUsersForAdmin,
  listUserSummariesForAdmin,
  getUserForAdmin,
  addUserSignal,
  removeUserSignal,
  setFeatureState,
  deleteFeatureState,
};
