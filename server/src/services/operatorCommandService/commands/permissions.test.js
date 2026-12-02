// Operator Permissions Command Tests
// Purpose: Pins admin authorization and the universal grant, revoke, and list command contract.
// Scope: Uses in-memory identity doubles; database persistence is tested by identityService.
const test = require('node:test');
const assert = require('node:assert/strict');
const { createPermissionsCommand } = require('./permissions');

const USER = {
  id: 'usr_11111111111111111111111111111111',
  nickname: 'alice',
  cookieUserIds: ['cu_11111111111111111111111111111111'],
  fingerprintIds: [],
  knownIps: [],
};
const PERMISSION = {
  key: 'example.feature',
  commandName: 'example-feature',
  label: 'Example feature',
  description: 'Allows access to the example feature.',
};

function harness({ isAdmin = true, granted = [] } = {}) {
  const replies = [];
  const changes = [];
  const handler = createPermissionsCommand({
    listUsersForAdmin: () => [USER],
    listUsersWithPermission: () => granted,
    listRegisteredPermissions: () => [PERMISSION],
    setUserPermission: (userId, permissionKey, options) => {
      changes.push({ userId, permissionKey, options });
      return USER;
    },
    sanitizeMentions: String,
    config: { commands: { prefix: 'rs' } },
  });
  const message = {
    actor: { id: 'admin-1', isAdmin },
    reply: async (payload) => replies.push(payload.content),
  };
  return { handler, message, replies, changes };
}

test('non-admin users cannot inspect or change grants', async () => {
  const { handler, message, replies } = harness({ isAdmin: false });
  await handler(message, ['list']);
  assert.match(replies[0], /Only admins/);
});

test('grant resolves a user and writes the registered permission key', async () => {
  const { handler, message, changes, replies } = harness();
  await handler(message, ['grant', 'example-feature', 'alice']);

  assert.equal(changes[0].userId, USER.id);
  assert.equal(changes[0].permissionKey, PERMISSION.key);
  assert.equal(changes[0].options.enabled, true);
  assert.match(replies[0], /Granted Example feature/);
});

test('list shows users holding a permission', async () => {
  const { handler, message, replies } = harness({ granted: [USER] });
  await handler(message, ['list', 'example-feature']);
  assert.match(replies[0], /alice/);
  assert.match(replies[0], new RegExp(USER.id));
});
