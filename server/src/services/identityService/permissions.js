const fs = require('node:fs');
const path = require('node:path');
const catalog = new Map();

function register(permission) {
  const { key, label, description, defaultEnabled } = permission;
  if (!/^[a-z][a-z-]*\.[a-z][a-z-]*$/.test(key) || !label || !description || typeof defaultEnabled !== 'boolean') {
    throw new Error(`Invalid permission declaration: ${key}`);
  }
  if (catalog.has(key)) throw new Error(`Duplicate permission: ${key}`);
  catalog.set(key, Object.freeze({ ...permission, commandName: key }));
}

// Load metadata independently of device availability and service startup order.
const serviceRoot = path.dirname(__dirname);
for (const entry of fs.readdirSync(serviceRoot, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue;
  const manifest = path.join(serviceRoot, entry.name, 'registerPermissions.js');
  if (fs.existsSync(manifest)) require(manifest)(register);
}

const permissions = Object.freeze([...catalog.values()].sort((a, b) =>
  (a.order ?? 100) - (b.order ?? 100) || a.label.localeCompare(b.label)));

function listRegisteredPermissions() {
  return permissions;
}

function requireRegisteredPermission(key) {
  const permission = catalog.get(key);
  if (!permission) throw new Error('Unknown user permission.');
  return permission;
}

module.exports = { listRegisteredPermissions, requireRegisteredPermission };
