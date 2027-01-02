// Configuration Database
// Purpose: Persists complete immutable configuration revisions, administrator accounts, and administrative audit history.
// Scope: Owns SQLite transactions and invariants; transport authorization and password hashing remain service concerns.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { resolveDataPath } = require('../helpers/dataPaths');
const { getAtPath, setAtPath } = require('../helpers/objectPath');
const { applySchemaMigrations } = require('./migrations');
const { createAdministratorStore } = require('./administrators');
const {
  defaultConfig,
  secretPaths,
  clone,
  normalizeConfig,
  assertValidConfig,
} = require('./validation');

const DEFAULT_DATABASE_PATH = resolveDataPath('configuration.sqlite');

function redactConfiguration(config) {
  const redacted = clone(config);
  const configuredSecrets = {};
  secretPaths.forEach((secretPath) => {
    configuredSecrets[secretPath] = Boolean(getAtPath(config, secretPath));
    setAtPath(redacted, secretPath, '');
  });
  return { config: redacted, configuredSecrets };
}

function createConfigurationDatabase({ databasePath = DEFAULT_DATABASE_PATH } = {}) {
  fs.mkdirSync(path.dirname(databasePath), { recursive: true });
  const db = new Database(databasePath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  applySchemaMigrations(db);

  const readActiveStatement = db.prepare(`
    SELECT r.id, r.config_json, r.created_at, r.actor, r.source
    FROM configuration_state s
    JOIN configuration_revisions r ON r.id = s.active_revision_id
    WHERE s.singleton = 1
  `);
  const insertRevisionStatement = db.prepare(`
    INSERT INTO configuration_revisions (config_json, created_at, actor, source)
    VALUES (?, ?, ?, ?)
  `);
  const activateRevisionStatement = db.prepare(`
    INSERT INTO configuration_state (singleton, active_revision_id)
    VALUES (1, ?)
    ON CONFLICT(singleton) DO UPDATE SET active_revision_id = excluded.active_revision_id
  `);
  const insertAuditStatement = db.prepare(`
    INSERT INTO administrative_audit_events (created_at, actor, action, details_json)
    VALUES (?, ?, ?, ?)
  `);

  function writeAudit(actor, action, details = {}) {
    /*
      Callers pass deliberately small, already-redacted metadata. Configuration
      values and password hashes never belong in audit details because audit
      history is routinely displayed and retained longer than request bodies.
    */
    insertAuditStatement.run(Date.now(), String(actor || 'system'), String(action), JSON.stringify(details));
  }

  const commitRevisionTransaction = db.transaction((config, metadata) => {
    const current = readActiveStatement.get();
    if (metadata.expectedRevision != null && Number(metadata.expectedRevision) !== Number(current?.id)) {
      const error = new Error('Configuration changed in another session. Reload before saving.');
      error.code = 'CONFIG_REVISION_CONFLICT';
      error.currentRevision = current?.id || null;
      throw error;
    }
    assertValidConfig(config);
    const createdAt = Date.now();
    const inserted = insertRevisionStatement.run(
      JSON.stringify(config),
      createdAt,
      String(metadata.actor || 'system'),
      String(metadata.source || 'admin'),
    );
    activateRevisionStatement.run(inserted.lastInsertRowid);
    writeAudit(metadata.actor, 'configuration.saved', {
      revision: Number(inserted.lastInsertRowid),
      source: String(metadata.source || 'admin'),
    });
    return Number(inserted.lastInsertRowid);
  });

  const initialActiveRow = readActiveStatement.get();
  if (!initialActiveRow) {
    commitRevisionTransaction(clone(defaultConfig), {
      actor: 'system',
      source: 'first-boot-defaults',
    });
  } else {
    /*
      New service-owned fields receive their declared defaults as a new revision on
      startup. Unknown or newly invalid fields still fail validation; this is a
      forward schema evolution path, not a compatibility layer that discards
      data it no longer understands.
    */
    const storedConfig = JSON.parse(initialActiveRow.config_json);
    const normalizedConfig = normalizeConfig(storedConfig);
    assertValidConfig(normalizedConfig);
    if (JSON.stringify(normalizedConfig) !== JSON.stringify(storedConfig)) {
      commitRevisionTransaction(normalizedConfig, {
        expectedRevision: Number(initialActiveRow.id),
        actor: 'system',
        source: 'registered-defaults',
      });
    }
  }

  function getActiveConfigurationRecord() {
    const row = readActiveStatement.get();
    if (!row) throw new Error('Active configuration revision is missing.');
    return {
      revision: Number(row.id),
      config: JSON.parse(row.config_json),
      createdAt: Number(row.created_at),
      actor: row.actor,
      source: row.source,
    };
  }

  function getClientConfiguration() {
    const record = getActiveConfigurationRecord();
    const redacted = redactConfiguration(record.config);
    return { ...record, ...redacted };
  }

  function updateConfiguration({
    value,
    expectedRevision,
    secretOperations = {},
    actor,
    source = 'admin-ui',
  }) {
    const active = getActiveConfigurationRecord();
    const candidate = clone(value);

    /*
      The browser edits one complete document, but its copy contains blank
      placeholders in place of every stored secret. Restore all current secret
      values first, then apply only explicit replace or clear operations. This
      keeps the full-document save model simple without ever sending an
      existing credential back to the browser.
    */
    secretPaths.forEach((secretPath) => {
      setAtPath(candidate, secretPath, getAtPath(active.config, secretPath));
      const operation = secretOperations[secretPath];
      if (!operation) return;
      if (operation.action === 'clear') setAtPath(candidate, secretPath, '');
      else if (operation.action === 'replace' && typeof operation.value === 'string' && operation.value.length > 0) {
        setAtPath(candidate, secretPath, operation.value);
      } else {
        throw new Error(`Invalid secret operation for ${secretPath}.`);
      }
    });

    return commitRevisionTransaction(candidate, {
      expectedRevision,
      actor,
      /*
        Administrative imports use this same safe update path but identify the
        selected filename in revision and audit history. The source remains
        server-controlled metadata and never contains configuration values.
      */
      source,
    });
  }

  function listConfigurationRevisions({ limit = 100 } = {}) {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 100)));
    return db.prepare(`
      SELECT id, created_at, actor, source
      FROM configuration_revisions
      ORDER BY id DESC
      LIMIT ?
    `).all(safeLimit).map((row) => ({
      revision: Number(row.id),
      createdAt: Number(row.created_at),
      actor: row.actor,
      source: row.source,
    }));
  }

  function restoreConfigurationRevision({ revision, expectedRevision, actor }) {
    const row = db.prepare('SELECT config_json FROM configuration_revisions WHERE id = ?').get(Number(revision));
    if (!row) throw new Error('Configuration revision not found.');
    // Older revisions predate newer fields; give those their declared defaults.
    const restoredConfig = normalizeConfig(JSON.parse(row.config_json));
    return commitRevisionTransaction(restoredConfig, {
      expectedRevision,
      actor,
      source: `rollback-from-${Number(revision)}`,
    });
  }

  const administrators = createAdministratorStore(db, writeAudit);

  function isSetupComplete() {
    return administrators.countLockdownAdministrators() > 0;
  }

  function listAuditEvents({ limit = 200 } = {}) {
    const safeLimit = Math.max(1, Math.min(1000, Math.floor(Number(limit) || 200)));
    return db.prepare(`
      SELECT id, created_at, actor, action, details_json
      FROM administrative_audit_events
      ORDER BY id DESC
      LIMIT ?
    `).all(safeLimit).map((row) => ({
      id: Number(row.id),
      createdAt: Number(row.created_at),
      actor: row.actor,
      action: row.action,
      details: JSON.parse(row.details_json),
    }));
  }

  function recordAuditEvent(actor, action, details = {}) {
    /*
      Operational admin services need the same persistent audit trail as
      configuration changes, but they must not gain access to the underlying
      statement or database handle. This narrow method retains the existing
      redacted-details contract at the database boundary.
    */
    writeAudit(actor, action, details);
  }

  const importConfigurationFileTransaction = db.transaction(({ config, administrators: importedAdministrators, actor, source }) => {
    // A setup upload initializes an empty installation; it is deliberately not
    // a general-purpose replacement path for a running server's configuration.
    if (isSetupComplete()) throw new Error('A configuration file cannot replace an initialized installation.');
    const normalized = assertValidConfig(normalizeConfig(config));
    const revision = commitRevisionTransaction(normalized, {
      expectedRevision: getActiveConfigurationRecord().revision,
      actor,
      source,
    });
    importedAdministrators.forEach((admin) => administrators.importAdministrator(admin, actor));
    if (!isSetupComplete()) throw new Error('The configuration file must contain at least one lockdown administrator.');
    writeAudit(actor, 'setup.configuration-file-imported', { revision, administratorCount: importedAdministrators.length, source });
    return revision;
  });

  function importConfigurationFile(payload) {
    return importConfigurationFileTransaction(payload);
  }

  function backupDatabase(destinationPath) {
    /*
      SQLite's online backup API produces one coherent database file while the
      live WAL-backed connection remains open. The backup service receives only
      this narrow operation, never the private database handle.
    */
    return db.backup(destinationPath);
  }

  return {
    databasePath,
    getActiveConfigurationRecord,
    getClientConfiguration,
    updateConfiguration,
    listConfigurationRevisions,
    restoreConfigurationRevision,
    ...administrators,
    isSetupComplete,
    listAuditEvents,
    recordAuditEvent,
    importConfigurationFile,
    backupDatabase,
    close: () => db.close(),
  };
}

module.exports = {
  createConfigurationDatabase,
};
