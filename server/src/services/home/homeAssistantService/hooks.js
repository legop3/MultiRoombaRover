// Home Assistant Hooks
// Purpose: Registers turn/mode/socket event handlers that invoke Home Assistant runtime operations.
// Scope: Owns permission-gated socket routes and service-triggered automation reevaluation wiring.
const io = require('../../../globals/io');
const { MODES, modeEvents } = require('../../access/modeManager');
const { isAdmin } = require('../../access/roleService');
const { onFeatureRequest } = require('../../access/featureAccess');

function registerHomeAssistantHooks(deps) {
  const {
    logger,
    getHaConfig,
    isLightControlLocked,
    setLightsLockedOn,
    toggleEntity,
    setEntityState,
    setLightColor,
    setLightWhite,
  } = deps;

  modeEvents.on('change', (mode) => {
    if (mode === MODES.ADMIN || mode === MODES.LOCKDOWN) {
      if (isLightControlLocked()) {
        setLightsLockedOn(false, { source: 'modeGateReset' }).catch((err) => {
          logger.warn('Failed to disable lights lock on mode change', err.message);
        });
      }
    }
  });

  io.on('connection', (socket) => {
    function isBlockedByRoomControlLock() {
      /*
        The lock is meant to keep normal users and automated room-control
        surfaces from changing the preferred room-light policy. Admins are the
        exception because they may need to correct a single lamp, verify a Home
        Assistant integration, or make an operational adjustment while the
        public controls remain locked.

        This server-side bypass is the authoritative rule. The React UI also
        enables admin controls for usability, but clients are not trusted to
        enforce permissions.
      */
      return isLightControlLocked() && !isAdmin(socket);
    }

    function onLightRequest(eventName, action) {
      onFeatureRequest(socket, eventName, 'activities.control', async (payload) => {
        if (isBlockedByRoomControlLock()) throw new Error('Room lights are locked');
        if (!payload.entityId) throw new Error('entityId required');
        await action(payload, { source: `socket:${socket.id}:${eventName}` });
      });
    }

    onLightRequest('homeAssistant:toggle', ({ entityId }, options) => toggleEntity(entityId, options));
    onLightRequest('homeAssistant:setState', ({ entityId, state }, options) => setEntityState(entityId, state, options));
    onLightRequest('homeAssistant:lightColor', ({ entityId, colorHex }) => setLightColor(entityId, colorHex));
    // The white temperature is read per request because this handler is
    // registered once and survives service reloads.
    onLightRequest('homeAssistant:lightWhite', ({ entityId }) => setLightWhite(entityId, getHaConfig()?.whiteKelvin));
  });
}

module.exports = {
  registerHomeAssistantHooks,
};
