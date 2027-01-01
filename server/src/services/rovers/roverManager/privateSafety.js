// Protects private rovers from their drivers: limits speed and backs away from
// bumps, cliffs, virtual walls and overcurrents.
const logger = require('../../../globals/logger').child('roverManager');
const { sendAlert } = require('../../notices/alertService');
const { ALERT_COLOR } = require('./constants');
const { clampInt } = require('./mathUtils');
const { rovers, privateSafetyStates, privateSafetyTimers } = require('./state');

function getSafetyState(roverId) {
  if (!privateSafetyStates.has(roverId)) {
    privateSafetyStates.set(roverId, { blockedUntil: 0, previous: {}, lastDriveDirection: null });
  }
  return privateSafetyStates.get(roverId);
}

// Stops the rover and keeps drivers off it for a while. With an escape drive it
// also moves that way for holdMs.
function triggerSafetyAction(roverId, mode, { cooldownMs, holdMs, escapeDrive = null, notify = true }) {
  const { issueCommand, setDriveCooldown } = require('../commandService');
  const send = (step, ...commands) => {
    try {
      commands.forEach((command) => issueCommand(roverId, command));
    } catch (err) {
      logger.warn(`Private safety ${step} failed`, { roverId, mode, error: err.message });
    }
  };
  const stop = { type: 'drive', driveDirect: { left: 0, right: 0 } };
  const blockedMs = Math.max(cooldownMs, holdMs);
  const blockedUntil = Date.now() + blockedMs;

  send('stop', stop, { type: 'motors', motorPwm: { main: 0, side: 0, vacuum: 0 } });
  clearTimeout(privateSafetyTimers.get(roverId));
  privateSafetyTimers.delete(roverId);
  if (escapeDrive) {
    send('backoff', { type: 'drive', driveDirect: escapeDrive });
    privateSafetyTimers.set(
      roverId,
      setTimeout(() => {
        send('backoff stop', stop);
        privateSafetyTimers.delete(roverId);
      }, holdMs),
    );
  }
  setDriveCooldown(roverId, blockedMs);
  getSafetyState(roverId).blockedUntil = blockedUntil;
  if (notify) {
    sendAlert({
      color: ALERT_COLOR,
      title: 'Private Safety',
      message: `${roverId} ${mode} safety triggered.`,
    });
  }
}

const straightBack = (speed) => ({ left: -speed, right: -speed });

// Virtual walls can be hit while turning or arcing, so the way out is the last
// commanded wheel directions reversed. Without a remembered command, straight
// reverse is the least surprising escape because virtual walls are meant to
// block forward travel into a restricted area.
function reverseOfLastDrive(roverId, speed) {
  const { left = 0, right = 0 } = getSafetyState(roverId).lastDriveDirection || {};
  return {
    left: -(left || right || 1) * speed,
    right: -(right || left || 1) * speed,
  };
}

function readHazards(sensors) {
  const { wheelOvercurrents: over, bumpsAndWheelDrops: bumps } = sensors;
  return {
    overcurrent: Boolean(over?.leftWheel || over?.rightWheel || over?.mainBrush || over?.sideBrush),
    bump: Boolean(bumps?.bumpLeft || bumps?.bumpRight),
    cliff: Boolean(sensors.cliffLeft || sensors.cliffFrontLeft || sensors.cliffFrontRight || sensors.cliffRight),
    virtualWall: Boolean(sensors.virtualWall),
  };
}

function rememberDriveDirection(roverId, driveDirect) {
  const left = Math.sign(clampInt(driveDirect.left, -500, 500, 0));
  const right = Math.sign(clampInt(driveDirect.right, -500, 500, 0));
  if (left === 0 && right === 0) return;
  // Store signs instead of raw speeds because safety escape speed is its own
  // configured value, so later speed-limit changes cannot make this stale.
  getSafetyState(roverId).lastDriveDirection = { left, right };
}

function createPrivateSafety({ getPrivateSafety, shouldApplyPrivateSafety, shouldApplyPrivateSensorSafety }) {
  function evaluatePrivateSafety(record, sensors) {
    const roverId = record.id;
    const state = getSafetyState(roverId);
    const hazards = readHazards(sensors);
    // Apart from virtual walls, only the moment a hazard appears counts.
    const appeared = (hazard) => hazards[hazard] && !state.previous[hazard];
    const blocked = Date.now() < state.blockedUntil;

    if (!shouldApplyPrivateSensorSafety(record)) {
      state.blockedUntil = 0;
      state.previous = hazards;
      return;
    }
    const safety = getPrivateSafety(record);
    const cooldownMs = safety.triggerCooldownMs;
    if (safety.virtualWallEnabled && hazards.virtualWall) {
      /*
        Virtual walls are different from bump/cliff edges: staying in the beam
        is itself unsafe, so the guard must keep asserting the stop/backoff
        command even while the normal private-safety cooldown is active. The
        repeated command path is intentional; only duplicate alerts/events are
        suppressed during the existing blocked window so a held wall signal does
        not flood chat/log surfaces at sensor-frame rate.
      */
      triggerSafetyAction(roverId, 'virtualWall', {
        cooldownMs,
        holdMs: safety.virtualWallBackoffMs,
        escapeDrive: reverseOfLastDrive(roverId, safety.virtualWallBackoffSpeed),
        notify: !blocked,
      });
    } else if (!blocked) {
      if (safety.hardOvercurrentEnabled && appeared('overcurrent')) {
        triggerSafetyAction(roverId, 'overcurrent', { cooldownMs, holdMs: safety.overcurrentStopMs });
      } else if (safety.hardBumpEnabled && appeared('bump')) {
        triggerSafetyAction(roverId, 'bump', {
          cooldownMs,
          holdMs: safety.bumpBackoffMs,
          escapeDrive: straightBack(safety.bumpBackoffSpeed),
        });
      } else if (safety.cliffEnabled && appeared('cliff')) {
        triggerSafetyAction(roverId, 'cliff', {
          cooldownMs,
          holdMs: safety.cliffBackoffMs,
          escapeDrive: straightBack(safety.cliffBackoffSpeed),
        });
      }
    }
    state.previous = hazards;
  }

  function applyPrivateDriveSafety(roverId, socket, driveDirect = null) {
    const id = String(roverId);
    const record = rovers.get(id);
    if (!record || !driveDirect || typeof driveDirect !== 'object') return driveDirect;
    if (!shouldApplyPrivateSafety(record, socket)) return driveDirect;
    const safety = getPrivateSafety(record);
    const limit = safety.speedLimitMaxWheelSpeed;
    const safeDrive = safety.speedLimitEnabled
      ? {
          ...driveDirect,
          left: clampInt(driveDirect.left, -limit, limit, 0),
          right: clampInt(driveDirect.right, -limit, limit, 0),
        }
      : driveDirect;
    rememberDriveDirection(id, safeDrive);
    return safeDrive;
  }

  return { evaluatePrivateSafety, applyPrivateDriveSafety };
}

module.exports = { createPrivateSafety };
