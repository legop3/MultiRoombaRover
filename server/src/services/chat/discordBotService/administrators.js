// Which Discord accounts belong to server administrators.
const { getConfigurationDatabase } = require('../../../configuration');

const configurationDatabase = getConfigurationDatabase();

function findDiscordAdministrator(discordId) {
  const normalizedDiscordId = String(discordId || '').trim();
  if (!normalizedDiscordId) return null;

  // Read the administrator registry at the moment Discord checks permission.
  // Setup imports and administrator edits happen after this module starts, so
  // a startup-only Set would remain stale until the whole server restarted.
  return configurationDatabase.listAdministrators().find(
    (administrator) => String(administrator.discordId || '').trim() === normalizedDiscordId,
  ) || null;
}

function isAdminUser(discordId) {
  return Boolean(findDiscordAdministrator(discordId));
}

function isLockdownAdminUser(discordId) {
  return findDiscordAdministrator(discordId)?.role === 'lockdown';
}

function getLockdownAdminIds() {
  // Moderation requests use the same live registry as command authorization,
  // ensuring newly imported or edited lockdown accounts receive DMs without a
  // restart or a second cache-synchronization system.
  return configurationDatabase.listAdministrators()
    .filter((administrator) => administrator.role === 'lockdown')
    .map((administrator) => String(administrator.discordId || '').trim())
    .filter(Boolean);
}

module.exports = { isAdminUser, isLockdownAdminUser, getLockdownAdminIds };
