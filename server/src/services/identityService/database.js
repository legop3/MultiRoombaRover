// Identity Database
// Purpose: Opens identity.sqlite and brings its schema up to date.
// Scope: Owns the only connection, stored JSON encoding, and permission-key migrations.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { resolveDataPath } = require('../../helpers/dataPaths');

const DB_PATH = resolveDataPath('identity.sqlite');
const STORE_VERSION = 6;
let db = null;

function encodeJson(value) {
  return JSON.stringify(value ?? null);
}

function decodeJson(raw, fallback = null) {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function getDb() {
  if (db) return db;

  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  db = new Database(DB_PATH);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const previousVersion = db.pragma('user_version', { simple: true });
  ensureSchema(db);
  db.exec(`
    CREATE TABLE IF NOT EXISTS access_defaults (key TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS access_users (user_id TEXT REFERENCES users(id) ON DELETE CASCADE, key TEXT, enabled INTEGER NOT NULL, PRIMARY KEY(user_id,key));
    CREATE TABLE IF NOT EXISTS access_review_messages (user_id TEXT REFERENCES users(id) ON DELETE CASCADE, admin_id TEXT, message_id TEXT UNIQUE, payload TEXT NOT NULL, PRIMARY KEY(user_id,admin_id));
    CREATE TABLE IF NOT EXISTS access_requests (user_id TEXT REFERENCES users(id) ON DELETE CASCADE, key TEXT, status TEXT NOT NULL, PRIMARY KEY(user_id,key));
  `);

  // Preserve decisions already made in the feature-permission system when its keys were renamed.
  // VIP, legacy grants, verification, and deterrence tables are never sources for this update.
  if (previousVersion < STORE_VERSION) db.transaction(() => {
    if (previousVersion === 4) {
      const renames = {
        'site': 'site.access',
        'chat': 'chat.send',
        'drive': 'rover.drive',
        'restricted': 'rover.drive-restricted',
        'private': 'rover.drive-open-private',
        'horn': 'rover.sound-horn',
        'accessories': 'rover.use-accessories',
        'mic': 'rover.transmit-microphone',
        'audio': 'rover.play-audio-file',
        'midi': 'rover.play-midi',
        'activities': 'activities.control',
        'lift': 'lift.operate',
        'neato': 'neato.operate',
        'room-audio': 'room.listen-audio',
        'remote': 'spectator.external-access',
        'ptz': 'camera.use-ptz',
        'multi-tab': 'session.multiple-driver-tabs',
      };
      for (const table of ['access_defaults', 'access_users', 'access_requests']) {
        const rename = db.prepare(`UPDATE ${table} SET key=? WHERE key=?`);
        for (const [oldKey, key] of Object.entries(renames)) rename.run(key, oldKey);
      }
    }
    for (const table of ['access_defaults', 'access_users', 'access_requests']) {
      db.prepare(`UPDATE ${table} SET key='site.restricted-access' WHERE key='rover.drive-restricted'`).run();
    }
    db.pragma(`user_version = ${STORE_VERSION}`);
  })();

  return db;
}

function backupDatabase(destinationPath) {
  /*
    Keep identity writes live while SQLite copies a transactionally consistent
    view into backup staging. Exposing the operation instead of the connection
    preserves this service as the sole owner of identity.sqlite.
  */
  return getDb().backup(destinationPath);
}

function ensureSchema(conn) {
  conn.exec(`
    create table if not exists users (
      id text primary key,
      created_at integer not null,
      updated_at integer not null,
      last_seen_at integer
    );

    create table if not exists user_cookie_ids (
      cookie_user_id text primary key,
      user_id text not null references users(id) on delete cascade,
      created_at integer not null,
      last_seen_at integer
    );
    create index if not exists idx_user_cookie_ids_user_id on user_cookie_ids(user_id);

    create table if not exists user_fingerprint_ids (
      fingerprint_id text primary key,
      user_id text not null references users(id) on delete cascade,
      created_at integer not null,
      last_seen_at integer
    );
    create index if not exists idx_user_fingerprint_ids_user_id on user_fingerprint_ids(user_id);

    create table if not exists user_nicknames (
      user_id text not null references users(id) on delete cascade,
      nickname text not null,
      first_seen_at integer not null,
      last_seen_at integer not null,
      primary key (user_id, nickname)
    );

    create table if not exists user_known_ips (
      user_id text not null references users(id) on delete cascade,
      ip text not null,
      first_seen_at integer not null,
      last_seen_at integer not null,
      primary key (user_id, ip)
    );

    create table if not exists user_status (
      user_id text primary key references users(id) on delete cascade,
      verified_enabled integer not null default 0,
      verified_at integer,
      verified_by text,
      deterrence_enabled integer not null default 0,
      deterrence_reason text,
      deterrence_at integer,
      deterrence_by text,
      muted_enabled integer not null default 0,
      muted_at integer,
      muted_by text
    );

    create table if not exists verification_requests (
      id text primary key,
      user_id text references users(id) on delete set null,
      cookie_user_id text,
      fingerprint_id text,
      nickname text,
      ip text,
      socket_id text,
      status text not null,
      decision text,
      created_at integer not null,
      resolved_at integer,
      resolved_by text,
      legacy_json text
    );
    create index if not exists idx_verification_requests_user_status on verification_requests(user_id, status);

    create table if not exists verification_dm_messages (
      message_id text primary key,
      request_id text not null references verification_requests(id) on delete cascade,
      admin_discord_id text,
      created_at integer not null
    );

    create table if not exists user_feature_state (
      user_id text not null references users(id) on delete cascade,
      namespace text not null,
      data_json text not null,
      created_at integer not null,
      updated_at integer not null,
      primary key (user_id, namespace)
    );

    create table if not exists user_permissions (
      user_id text not null references users(id) on delete cascade,
      permission_key text not null,
      granted_at integer not null,
      granted_by text,
      primary key (user_id, permission_key)
    );
    create index if not exists idx_user_permissions_key on user_permissions(permission_key);

    create table if not exists legacy_imports (
      source text not null,
      legacy_id text not null,
      user_id text references users(id) on delete set null,
      imported_at integer not null,
      data_json text,
      primary key (source, legacy_id)
    );

  `);

  /*
    SQLite's `create table if not exists` leaves an existing table untouched.
    Add the mute columns explicitly for installations created before store
    version 2. Permission grants now live in their own normalized table, so the
    obsolete audio-specific status columns are deliberately removed instead of
    carrying old grants into the new capability system.
  */
  const statusColumns = new Set(
    conn.prepare('pragma table_info(user_status)').all().map((column) => column.name),
  );
  if (!statusColumns.has('muted_enabled')) {
    conn.exec('alter table user_status add column muted_enabled integer not null default 0');
  }
  if (!statusColumns.has('muted_at')) {
    conn.exec('alter table user_status add column muted_at integer');
  }
  if (!statusColumns.has('muted_by')) {
    conn.exec('alter table user_status add column muted_by text');
  }
  ['audio_gain_boost_enabled', 'audio_gain_boost_at', 'audio_gain_boost_by'].forEach((column) => {
    if (statusColumns.has(column)) conn.exec(`alter table user_status drop column ${column}`);
  });
  // Old personal fractions were identity-backed feature state. The replacement
  // is intentionally browser-local, so retaining these unreachable rows would
  // make the database page imply that they still control runtime behavior.
  conn.prepare('delete from user_feature_state where namespace = ?').run('audioGains');
}

module.exports = {
  getDb,
  backupDatabase,
  encodeJson,
  decodeJson,
};
