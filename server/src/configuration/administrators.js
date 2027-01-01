// Administrator Store
// Purpose: Keeps administrator accounts and their sign-in sessions, and makes sure one lockdown administrator always remains.
function normalizeUsername(value) {
  const username = String(value || '').trim();
  if (!/^[a-zA-Z0-9_.-]{1,64}$/.test(username)) {
    throw new Error('Administrator username must be 1-64 letters, numbers, dots, underscores, or hyphens.');
  }
  return username;
}

function normalizeRole(value) {
  if (value === 'admin' || value === 'lockdown') return value;
  throw new Error('Administrator role must be admin or lockdown.');
}

function createAdministratorStore(db, writeAudit) {
  function listAdministrators() {
    return db.prepare(`
      SELECT id, username, discord_id, role, created_at, updated_at
      FROM administrators
      ORDER BY username COLLATE NOCASE
    `).all().map((row) => ({
      id: Number(row.id),
      username: row.username,
      discordId: row.discord_id || '',
      role: row.role,
      createdAt: Number(row.created_at),
      updatedAt: Number(row.updated_at),
    }));
  }

  function findAdministratorForAuthentication(username) {
    const normalized = String(username || '').trim();
    if (!normalized) return null;
    const row = db.prepare(`
      SELECT id, username, password_hash, discord_id, role
      FROM administrators
      WHERE username = ? COLLATE NOCASE
    `).get(normalized);
    if (!row) return null;
    return {
      id: Number(row.id),
      username: row.username,
      passwordHash: row.password_hash,
      discordId: row.discord_id || '',
      role: row.role,
    };
  }

  const createAdminSession = db.transaction((tokenHash, administratorId, expiresAt) => {
    db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(Date.now());
    db.prepare('INSERT INTO admin_sessions (token_hash, administrator_id, expires_at) VALUES (?, ?, ?)')
      .run(tokenHash, administratorId, expiresAt);
  });

  function findAdminSession(tokenHash) {
    return db.prepare(`
      SELECT a.id, a.username, a.discord_id AS discordId, a.role, s.expires_at AS expiresAt
      FROM admin_sessions s JOIN administrators a ON a.id = s.administrator_id
      WHERE s.token_hash = ? AND s.expires_at > ?
    `).get(tokenHash, Date.now());
  }

  function revokeAdminSession(tokenHash) {
    db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
  }

  function countLockdownAdministrators() {
    return Number(db.prepare("SELECT COUNT(*) AS count FROM administrators WHERE role = 'lockdown'").get().count);
  }

  const createAdministratorTransaction = db.transaction((admin, actor, audit = true) => {
    const username = normalizeUsername(admin.username);
    const role = normalizeRole(admin.role);
    const passwordHash = String(admin.passwordHash || '').trim();
    if (!passwordHash) throw new Error('Administrator password hash is required.');
    const now = Date.now();
    const result = db.prepare(`
      INSERT INTO administrators (username, password_hash, discord_id, role, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(username, passwordHash, String(admin.discordId || '').trim() || null, role, now, now);
    if (audit) writeAudit(actor, 'administrator.created', { administratorId: Number(result.lastInsertRowid), username, role });
    return Number(result.lastInsertRowid);
  });

  function createAdministrator(admin, actor = 'system') {
    const id = createAdministratorTransaction(admin, actor, true);
    return listAdministrators().find((entry) => entry.id === id);
  }

  const updateAdministratorTransaction = db.transaction((id, changes, actor) => {
    const current = db.prepare('SELECT * FROM administrators WHERE id = ?').get(Number(id));
    if (!current) throw new Error('Administrator not found.');
    const username = changes.username == null ? current.username : normalizeUsername(changes.username);
    const role = changes.role == null ? current.role : normalizeRole(changes.role);
    const discordId = changes.discordId == null ? current.discord_id : String(changes.discordId || '').trim() || null;
    const passwordHash = changes.passwordHash == null ? current.password_hash : String(changes.passwordHash || '').trim();
    if (!passwordHash) throw new Error('Administrator password hash is required.');
    if (current.role === 'lockdown' && role !== 'lockdown' && countLockdownAdministrators() <= 1) {
      throw new Error('The final lockdown administrator cannot be demoted.');
    }
    db.prepare(`
      UPDATE administrators
      SET username = ?, password_hash = ?, discord_id = ?, role = ?, updated_at = ?
      WHERE id = ?
    `).run(username, passwordHash, discordId, role, Date.now(), Number(id));
    if (passwordHash !== current.password_hash) {
      db.prepare('DELETE FROM admin_sessions WHERE administrator_id = ?').run(Number(id));
    }
    writeAudit(actor, 'administrator.updated', { administratorId: Number(id), username, role, passwordChanged: changes.passwordHash != null });
  });

  function updateAdministrator(id, changes, actor) {
    updateAdministratorTransaction(id, changes || {}, actor || 'system');
    return listAdministrators().find((entry) => entry.id === Number(id));
  }

  const deleteAdministratorTransaction = db.transaction((id, actor) => {
    const current = db.prepare('SELECT * FROM administrators WHERE id = ?').get(Number(id));
    if (!current) throw new Error('Administrator not found.');
    if (current.role === 'lockdown' && countLockdownAdministrators() <= 1) {
      throw new Error('The final lockdown administrator cannot be removed.');
    }
    db.prepare('DELETE FROM administrators WHERE id = ?').run(Number(id));
    writeAudit(actor, 'administrator.deleted', { administratorId: Number(id), username: current.username, role: current.role });
  });

  function deleteAdministrator(id, actor = 'system') {
    deleteAdministratorTransaction(id, actor);
  }

  return {
    createAdminSession,
    findAdminSession,
    revokeAdminSession,
    listAdministrators,
    findAdministratorForAuthentication,
    createAdministrator,
    // The import writes one audit entry for the whole file instead of one per account.
    importAdministrator: (admin, actor) => createAdministratorTransaction(admin, actor, false),
    updateAdministrator,
    deleteAdministrator,
    countLockdownAdministrators,
  };
}

module.exports = { createAdministratorStore };
