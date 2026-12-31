// Keep a single editable review message in each lockdown admin's DM with the bot.
const { identityEvents, getDb, getAccess, getUserById, setUserPermission, declineAccess } = require('../../../access/identityService');

module.exports = function registerPermissionReviews({ client, logger, getLockdownAdminIds, isLockdownAdminUser }) {
  const dirty = new Set();
  let running = false;
  let stopped = false;

  async function syncUser(userId) {
    const db = getDb();
    const pending = getAccess(userId).filter(p => p.request === 'pending');
    const nickname = getUserById(userId, { includeFeatures: false })?.nickname || userId;
    const options = pending.slice(0, 25).map(p => ({
      label: p.label.slice(0, 100), value: p.key, description: p.description.slice(0, 100),
    }));
    const payload = {
      allowedMentions: { parse: [] },
      embeds: [{
        title: 'Permission requests',
        author: { name: nickname },
        description: pending.length ? options.map(p => '• ' + p.label).join('\n') : 'All requests reviewed.',
        footer: { text: userId },
        color: pending.length ? 0x38bdf8 : 0x64748b,
      }],
      components: options.length ? ['Approve', 'Decline'].map(action => ({
        type: 1, components: [{ type: 3, custom_id: 'permission-review:' + action, placeholder: action + ' a permission request', options }],
      })) : [],
    };
    const fingerprint = JSON.stringify(payload);
    for (const adminId of getLockdownAdminIds()) {
      if (stopped) return;
      try {
        const saved = db.prepare('SELECT * FROM access_review_messages WHERE user_id=? AND admin_id=?').get(userId, adminId);
        if (saved?.payload === fingerprint || (!saved && !pending.length)) continue;
        const dm = await (await client.users.fetch(adminId)).createDM();
        let message;
        if (saved) {
          try { message = await dm.messages.edit(saved.message_id, payload); }
          catch (error) { if (error.code !== 10008) throw error; }
        }
        if (!message && pending.length) message = await dm.send(payload);
        if (message) db.prepare('INSERT OR REPLACE INTO access_review_messages VALUES (?, ?, ?, ?)').run(userId, adminId, message.id, fingerprint);
      } catch (error) {
        logger.warn('Permission review DM delivery failed', { adminId, userId, error: error.message });
      }
    }
  }

  async function drain() {
    if (running || !client.isReady()) return;
    running = true;
    try {
      for (const userId of dirty) {
        dirty.delete(userId);
        if (stopped) break;
        try { await syncUser(userId); }
        catch (error) { logger.warn('Permission review sync failed', error.message); }
      }
    } finally { running = false; }
  }

  function refreshAll() {
    const ids = getDb().prepare("SELECT user_id FROM access_requests WHERE status='pending' UNION SELECT user_id FROM access_review_messages").all();
    for (const row of ids) dirty.add(row.user_id);
    void drain();
  }
  function changed({ reason, userId }) {
    if (reason === 'access_default') return refreshAll();
    if (userId && ['access', 'request'].includes(reason)) {
      dirty.add(userId);
      void drain();
    }
  }
  async function review(interaction) {
    if (!interaction.isStringSelectMenu() || !interaction.customId.startsWith('permission-review:')) return;
    try {
      const row = getDb().prepare('SELECT user_id FROM access_review_messages WHERE message_id=? AND admin_id=?').get(interaction.message.id, interaction.user.id);
      if (!row || !isLockdownAdminUser(interaction.user.id)) throw new Error('Lockdown admin access required.');
      const key = interaction.values[0];
      if (interaction.customId === 'permission-review:Approve') setUserPermission(row.user_id, key, { enabled: true, approveRequest: true });
      else declineAccess(row.user_id, key);
      await interaction.deferUpdate();
    } catch (error) {
      await interaction.reply({ content: error.message, ephemeral: true }).catch(err => logger.warn('Discord review response failed', err.message));
    }
  }
  identityEvents.on('change', changed);
  client.on('clientReady', refreshAll);
  client.on('interactionCreate', review);
  return () => {
    stopped = true;
    identityEvents.off('change', changed);
    client.off('clientReady', refreshAll);
    client.off('interactionCreate', review);
  };
};
