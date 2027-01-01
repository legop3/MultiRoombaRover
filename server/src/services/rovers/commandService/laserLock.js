// Laser Lock
// Purpose: Keeps every rover laser off for as long as the room lights are locked on.
const roverManager = require('../roverManager');
const homeAssistantService = require('../../home/homeAssistantService');
const logger = require('../../../globals/logger').child('commandService');

function isRoomLightsLockedOn() {
  return Boolean(homeAssistantService.getLightPolicyState?.()?.lockedOn);
}

function getLaserAction(payload = {}) {
  return String(payload?.laser?.action || 'toggle').trim().toLowerCase() || 'toggle';
}

function isLaserBlockedByRoomLights(payload = {}) {
  if (!isRoomLightsLockedOn()) return false;
  // A locked-on room-light policy means the laser must not emit. Explicit off
  // commands are still allowed so cleanup paths can force a safe state.
  return getLaserAction(payload) !== 'off';
}

function forceAllRoverLasersOff(issueCommand, reason) {
  const attempted = [];
  const failed = [];
  roverManager.rovers.forEach((record) => {
    if (!record?.ws || !record?.meta?.laser?.enabled) return;
    const roverId = String(record.id);
    try {
      issueCommand(roverId, {
        type: 'laser',
        laser: { action: 'off' },
      });
      attempted.push(roverId);
    } catch (err) {
      failed.push({ roverId, error: err.message });
    }
  });
  if (attempted.length || failed.length) {
    logger.info('Forced rover lasers off', { reason, attempted, failed });
  }
}

function enforceLaserRoomLightLock(issueCommand, reason) {
  if (!isRoomLightsLockedOn()) return;
  forceAllRoverLasersOff(issueCommand, reason);
}

function watchRoomLightLock(issueCommand) {
  let wasLockedOn = isRoomLightsLockedOn();
  homeAssistantService.homeAssistantEvents.on('update', () => {
    const lockedOn = isRoomLightsLockedOn();
    if (lockedOn && !wasLockedOn) {
      enforceLaserRoomLightLock(issueCommand, 'roomLightsLockedOn');
    }
    wasLockedOn = lockedOn;
  });

  roverManager.managerEvents.on('rover', (event = {}) => {
    // A rover can reconnect with laser.initialOn enabled or stale hardware state.
    // When room lights are locked on, every newly upserted rover gets an explicit
    // off command so the lock policy is true even across reconnects.
    if (event.action === 'upsert') {
      enforceLaserRoomLightLock(issueCommand, 'roverUpsertWhileRoomLightsLockedOn');
    }
  });
}

module.exports = { isLaserBlockedByRoomLights, watchRoomLightLock };
