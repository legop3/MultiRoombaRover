// Feature Access
// Purpose: One rule for who may use the shared room features, such as the lift, the Neato and the room lights.
// Scope: The services that own the hardware call this, so a modified client cannot bypass the UI.
const { canUse } = require('../identityService');
const { getMode, MODES } = require('../modeManager');
const { isAdmin, isLockdownAdmin } = require('../roleService');

// Everyone with the permission may act in open and turns modes. Admin mode
// needs an admin, and lockdown needs the stronger lockdown admin role. The mode
// is read for this socket because restricted mode differs per person.
function assertFeatureAccess(socket, permission) {
  if (!canUse(socket, permission)) throw new Error('Permission required');
  const mode = getMode(socket);
  if (mode === MODES.ADMIN && !isAdmin(socket)) throw new Error('Admin mode: admins only');
  if (mode === MODES.LOCKDOWN && !isLockdownAdmin(socket)) throw new Error('Server in lockdown');
}

// Registers a socket event that checks access, runs the action, and always
// answers with either { success, ...result } or { error }.
function onFeatureRequest(socket, eventName, permission, action) {
  socket.on(eventName, async (payload, cb = () => {}) => {
    try {
      assertFeatureAccess(socket, permission);
      cb({ success: true, ...(await action(payload || {})) });
    } catch (err) {
      cb({ error: err.message });
    }
  });
}

module.exports = { assertFeatureAccess, onFeatureRequest };
