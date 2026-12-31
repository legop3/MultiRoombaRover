// Operator Permissions Command
// Purpose: Lets administrators inspect and change registered positive user capabilities.
// Scope: Resolves canonical users and delegates persistence to identityService without embedding feature-specific permission logic.
const { resolveIdentitySelector, resolvePermissionSelector } = require('./resolvers');
const { getCommandConfig } = require('../config');

function commandCandidates(users = []) {
  return users.map((user) => ({
    ...user,
    userId: user.id,
    cookieUserId: user.cookieUserIds?.[0] || null,
    fingerprintId: user.fingerprintIds?.[0] || null,
  }));
}

function createPermissionsCommand({
  listUsersForAdmin,
  listUsersWithPermission,
  listRegisteredPermissions,
  setUserPermission,
  sanitizeMentions,
  config,
}) {
  const { prefix } = getCommandConfig(config);
  const plain = { parse: [], repliedUser: false };

  function helpText() {
    return [
      '**User permissions**',
      `Example: \`${prefix} permissions grant microphone for Alice Smith\`.`,
      'User and permission names support fuzzy matching. Use a full key or user ID to resolve a tie.',
      'On, off, and default are aliases for grant, revoke, and reset.',
      `- \`${prefix} permissions inspect <user>\`: show effective permissions.`,
      `- \`${prefix} permissions reset <permission> for <user>\`: use the default.`,
      `- \`${prefix} permissions list\`: list permission names and keys.`,
      `- \`${prefix} permissions list <permission>\`: list users with a permission.`,
      `- \`${prefix} permissions grant <permission> for <user>\`: grant a permission.`,
      `- \`${prefix} permissions revoke <permission> for <user>\`: revoke a permission.`,
    ].join('\n');
  }

  return async function handlePermissionsCommand(message, tokens = []) {
    if (!message.actor?.isAdmin) {
      return message.reply({ content: 'Only admins can manage user permissions.', allowedMentions: plain });
    }

    const verb = (tokens.shift() || 'help').toLowerCase();
    const action = new Map([['on', 'grant'], ['off', 'revoke'], ['default', 'reset']]).get(verb) || verb;
    if (action === 'help') return message.reply({ content: helpText(), allowedMentions: plain });

    if (action === 'inspect') {
      const resolved = resolveIdentitySelector(tokens.join(' ').trim(), commandCandidates(listUsersForAdmin()));
      if (resolved.error) return message.reply({ content: sanitizeMentions(resolved.error), allowedMentions: plain });
      const rows = require('../../../access/identityService').getAccess(resolved.record.id);
      const lines = rows.map(p => `${p.label}: ${p.enabled ? 'allowed' : 'denied'}${p.override === null ? ' (default)' : ''}`);
      return message.reply({ content: sanitizeMentions([resolved.record.nickname || resolved.record.id, ...lines].join('\n')), allowedMentions: plain });
    }
    if (action !== 'list' && action !== 'grant' && action !== 'revoke' && action !== 'reset') {
      return message.reply({ content: `Unknown permissions command.\n${helpText()}`, allowedMentions: plain });
    }

    const catalog = listRegisteredPermissions();
    if (!tokens.length && action === 'list') {
      return message.reply({ content: catalog.map(p => `\`${p.key}\` - ${p.label}`).join('\n'), allowedMentions: plain });
    }
    // An explicit separator allows both the permission and the nickname to contain spaces.
    // The short form still accepts a single key followed by a multi-word nickname.
    const separator = tokens.findIndex(token => token.toLowerCase() === 'for');
    const query = action === 'list' ? tokens.join(' ') : separator > 0 ? tokens.splice(0, separator).join(' ') : tokens.shift();
    if (action !== 'list' && separator > 0) tokens.shift();
    const match = resolvePermissionSelector(query, catalog);
    if (match.error) return message.reply({ content: sanitizeMentions(match.error), allowedMentions: plain });
    const permission = match.record;

    if (action === 'list') {
      const users = listUsersWithPermission(permission.key);
      if (!users.length) return message.reply({ content: `No users have ${permission.label}.`, allowedMentions: plain });
      const lines = users.map((user, index) => (
        `${index + 1}. ${user.nickname || 'unknown'} | ${user.id}`
      ));
      return message.reply({
        content: sanitizeMentions([`${permission.label}:`, ...lines].join('\n').slice(0, 1900)),
        allowedMentions: plain,
      });
    }

    const selector = tokens.join(' ').trim();
    if (!selector) {
      return message.reply({
        content: `Usage: \`${prefix} permissions ${action} ${permission.commandName} <user>\``,
        allowedMentions: plain,
      });
    }

    const resolved = resolveIdentitySelector(selector, commandCandidates(listUsersForAdmin()));
    if (resolved.error) return message.reply({ content: sanitizeMentions(resolved.error), allowedMentions: plain });

    try {
      const user = setUserPermission(resolved.record.id, permission.key, {
        enabled: action === 'reset' ? null : action === 'grant',
        actor: message.actor?.id || null,
        at: Date.now(),
      });
      const result = action === 'grant' ? 'Granted' : action === 'revoke' ? 'Revoked' : 'Reset';
      const enabled = action === 'reset' ? user.permissions.some(p => p.key === permission.key) : action === 'grant';
      return message.reply({
        content: sanitizeMentions(`${result} ${permission.label} (${permission.key}) for ${user.nickname || 'unknown'} (${user.id}). Access is ${enabled ? 'allowed' : 'denied'}${action === 'reset' ? ' by default' : ''}.`),
        allowedMentions: plain,
      });
    } catch (err) {
      return message.reply({ content: sanitizeMentions(`Permission update failed: ${err.message}`), allowedMentions: plain });
    }
  };
}

module.exports = { createPermissionsCommand };
