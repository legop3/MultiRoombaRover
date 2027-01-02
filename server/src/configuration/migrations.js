// Configuration Database Migrations
// Purpose: Applies ordered, transactional schema changes to the configuration and administration database.
// Scope: Upgrades database structure and stored configuration documents before current-schema validation.
const migrations = [
  {
    version: 1,
    sql: `
      CREATE TABLE configuration_revisions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        config_json TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        actor TEXT NOT NULL,
        source TEXT NOT NULL
      );

      CREATE TABLE configuration_state (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        active_revision_id INTEGER NOT NULL REFERENCES configuration_revisions(id)
      );

      CREATE TABLE administrators (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL COLLATE NOCASE UNIQUE,
        password_hash TEXT NOT NULL,
        discord_id TEXT,
        role TEXT NOT NULL CHECK (role IN ('admin', 'lockdown')),
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );

      CREATE TABLE administrative_audit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at INTEGER NOT NULL,
        actor TEXT NOT NULL,
        action TEXT NOT NULL,
        details_json TEXT NOT NULL
      );
    `,
  },
  {
    version: 2,
    run(db) {
      const rows = db.prepare('SELECT id, config_json FROM configuration_revisions').all();
      const update = db.prepare('UPDATE configuration_revisions SET config_json = ? WHERE id = ?');

      rows.forEach((row) => {
        const config = JSON.parse(row.config_json);
        /*
          publicUrl was formerly repeated under inter-instance, Discord, and
          media settings. Preserve the public identity already selected by the
          operator: enabled consumers win first, then non-example values, with
          inter-instance winning an otherwise equal conflict. Remove only the
          three fields replaced by the root setting and fixed /video proxy.
        */
        const previousInterInstanceUrl = config.interInstance?.profile?.publicUrl;
        const previousDiscordUrl = config.discord?.siteUrl;
        const previousCandidates = [
          config.interInstance?.enabled ? previousInterInstanceUrl : '',
          config.discord?.enabled ? previousDiscordUrl : '',
          previousInterInstanceUrl !== 'https://rover.example.com' ? previousInterInstanceUrl : '',
          previousDiscordUrl !== 'https://rover.example.com' ? previousDiscordUrl : '',
          previousInterInstanceUrl,
          previousDiscordUrl,
        ];
        config.publicUrl = config.publicUrl
          || previousCandidates.find((value) => typeof value === 'string' && value.trim())
          || 'https://rover.example.com';
        if (config.interInstance?.profile) delete config.interInstance.profile.publicUrl;
        if (config.discord) delete config.discord.siteUrl;
        if (config.media) delete config.media.whepBaseUrl;
        update.run(JSON.stringify(config), row.id);
      });
    },
  },
  {
    version: 3,
    run(db) {
      // Migrate historical revisions too, so rolling back settings cannot
      // restore the removed training-visit limit and break startup again.
      db.prepare(`
        UPDATE configuration_revisions
        SET config_json = json_remove(config_json, '$.roverLearning.training.roundsPerSession')
        WHERE json_type(config_json, '$.roverLearning.training.roundsPerSession') IS NOT NULL
      `).run();
    },
  },
  {
    version: 4,
    run(db) {
      const rows = db.prepare('SELECT id, config_json FROM configuration_revisions').all();
      const update = db.prepare('UPDATE configuration_revisions SET config_json = ? WHERE id = ?');
      // Upgrade history as well as the active revision so a settings rollback
      // cannot reintroduce fields rejected by the new Automations schema.
      for (const row of rows) {
        const config = JSON.parse(row.config_json);
        let changed = false;
        for (const item of config.homeAssistantActivities?.items || []) {
          const hasAction = Object.hasOwn(item, 'idleAction');
          const hasValue = Object.hasOwn(item, 'idleValue');
          if (!hasAction && !hasValue) continue;
          item.automations ??= {};
          item.automations.idle ??= {};
          // Preserve any explicitly saved new-format setting when both formats
          // exist, including an empty text value used to clear an entity.
          if (hasAction && !Object.hasOwn(item.automations.idle, 'action')) item.automations.idle.action = item.idleAction;
          if (hasValue && !Object.hasOwn(item.automations.idle, 'value')) item.automations.idle.value = item.idleValue;
          delete item.idleAction;
          delete item.idleValue;
          changed = true;
        }
        if (changed) update.run(JSON.stringify(config), row.id);
      }
    },
  },
  {
    version: 5,
    sql: `
      CREATE TABLE admin_sessions (
        token_hash TEXT PRIMARY KEY,
        administrator_id INTEGER NOT NULL REFERENCES administrators(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      );
    `,
  },
  {
    version: 6,
    // Discard obsolete settings from stored revisions without importing any grants.
    sql: `UPDATE configuration_revisions SET config_json = json_remove(config_json,
      '$.roverLearning.training', '$.roverLearning.driving',
      '$.bandwidthSavings.multiTabProtection', '$.bandwidthSavings.externalSpectatorAccess')`,
  },
  {
    version: 7,
    run(db) {
      const rows = db.prepare('SELECT id, config_json FROM configuration_revisions').all();
      const update = db.prepare('UPDATE configuration_revisions SET config_json = ? WHERE id = ?');
      // Room lights take their type from the entity ID. History is changed too,
      // so a rollback cannot restore a field the schema now rejects.
      for (const row of rows) {
        const config = JSON.parse(row.config_json);
        const typed = (config.homeAssistant?.entities || []).filter((entity) => Object.hasOwn(entity, 'type'));
        if (!typed.length) continue;
        typed.forEach((entity) => { delete entity.type; });
        update.run(JSON.stringify(config), row.id);
      }
    },
  },
  {
    version: 8,
    // Buttons are now learned from a real press. The old entity and device
    // mappings cannot be converted, so they must be picked again.
    sql: `UPDATE configuration_revisions SET config_json = json_set(config_json, '$.homeAssistant.buttons', json('[]'))
      WHERE json_type(config_json, '$.homeAssistant.buttons') IS NOT NULL`,
  },
];

function applySchemaMigrations(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      applied_at INTEGER NOT NULL
    );
  `);
  const applied = new Set(db.prepare('SELECT version FROM schema_migrations').all().map((row) => Number(row.version)));
  const record = db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)');

  migrations.forEach((migration) => {
    if (applied.has(migration.version)) return;
    /*
      Schema SQL and its version marker are one transaction. A process failure
      can therefore retry the migration cleanly instead of finding a partially
      changed database whose version incorrectly appears current.
    */
    db.transaction(() => {
      if (migration.sql) db.exec(migration.sql);
      if (migration.run) migration.run(db);
      record.run(migration.version, Date.now());
    })();
  });
}

module.exports = {
  migrations,
  applySchemaMigrations,
};
