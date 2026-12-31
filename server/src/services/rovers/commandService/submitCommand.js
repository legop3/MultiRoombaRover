// Command Submission
// Purpose: The authorization and safety boundary every user command passes before it reaches a rover.
const roverManager = require('../roverManager');
const { canUse } = require('../../access/identityService');
const { isAdmin, isLockdownAdmin } = require('../../access/roleService');
const { isDeterred } = require('../../access/verificationService');
const logger = require('../../../globals/logger').child('commandService');
const { isHeadlightBlocked } = require('../../home/buttonBoxService/rewards/definitions/darkness');
const overcurrentProtectionService = require('../overcurrentProtectionService');
const { issueCommand, isDriveCoolingDown, commandEvents } = require('./issueCommand');
const { isLaserBlockedByRoomLights } = require('./laserLock');
const { noteDriveActivity, noteUserIntent } = require('./driverActivity');

const ACCESSORY_TYPES = ['motors', 'headlight', 'laser', 'servo', 'peripheral'];
const MANAGEMENT_TYPES = ['reboot', 'update'];

// Room effects switch a light off for everyone. Pressing its button then is not an error.
function ignoredReason(type, payload) {
  if (type === 'headlight' && isHeadlightBlocked()) return 'darknessActive';
  if (type === 'laser' && isLaserBlockedByRoomLights(payload)) return 'roomLightsLockedOn';
  return null;
}

function requiredPermission(type, raw) {
  if (type === 'song' || raw?.[0] === 140 || raw?.[0] === 141) return 'rover.play-midi';
  if (type === 'horn') return 'rover.sound-horn';
  // Roomba's raw motor, PWM and LED commands control the same accessories as structured commands.
  if (ACCESSORY_TYPES.includes(type) || [138, 139, 144].includes(raw?.[0])) return 'rover.use-accessories';
  return null;
}

// Raw OI drive normalization belongs at the command boundary, not in
// the docking controller. Keep ordinary protection handling intact.
function normalizeRawDrive(type, payload, raw) {
  if ([137, 145].includes(raw?.[0]) && raw.length !== 5) throw new Error('Invalid raw drive command');
  if (raw?.[0] !== 145) return { type, payload };
  return { type: 'drive', payload: { driveDirect: { left: raw.readInt16BE(3), right: raw.readInt16BE(1) } } };
}

function applyDriveSafety(socket, roverId, payload, admin) {
  if (!admin) {
    const safeDrive = roverManager.applyPrivateDriveSafety(roverId, socket, payload.driveDirect);
    if (safeDrive) payload.driveDirect = safeDrive;
  }
  const left = Number(payload.driveDirect.left);
  const right = Number(payload.driveDirect.right);
  if (!admin && isDriveCoolingDown(roverId) && Math.max(Math.abs(left), Math.abs(right)) > 0) {
    throw new Error(isLockdownAdmin(socket) ? 'Drive blocked: cooldown' : 'Drive blocked: safety cooldown');
  }
  noteDriveActivity(roverId, { left, right }, socket.id, admin);
}

function submitCommand(socket, { roverId, type, data } = {}, cb) {
  const reply = typeof cb === 'function' ? cb : () => {};
  try {
    if (!roverId) throw new Error('roverId required');
    if (!type) throw new Error('type required');
    if (type === 'speaker') throw new Error('Speaker command is service-managed');

    let payload = data ? { ...data } : {};
    const ignored = ignoredReason(type, payload);
    if (ignored) {
      logger.info('Ignoring command', { socketId: socket.id, roverId, type, reason: ignored });
      reply({ ignored: true, reason: ignored });
      return;
    }

    const raw = payload.raw ? Buffer.from(payload.raw, 'base64') : null;
    const admin = isAdmin(socket);
    if (!admin && isDeterred(socket)) throw new Error('Not authorized');
    const permission = requiredPermission(type, raw);
    if (permission && !canUse(socket, permission)) throw new Error('Permission required');

    // Rover updates run a privileged, root-owned helper on the rover, so these
    // are admin-only instead of relying on drive ownership: having a turn should
    // not grant system maintenance privileges.
    if (MANAGEMENT_TYPES.includes(type)) {
      if (!admin) throw new Error('Not authorized');
      reply({ id: issueCommand(roverId, { ...payload, type }) });
      return;
    }

    if (!roverManager.canDrive(roverId, socket)) throw new Error('Not your turn or no control');
    const record = roverManager.rovers.get(roverId);
    if (!record?.ws) throw new Error('Rover offline');

    ({ type, payload } = normalizeRawDrive(type, payload, raw));
    if (type === 'drive' && payload.driveDirect) applyDriveSafety(socket, roverId, payload, admin);

    const docking = require('../dockingService');
    // Keep tracking the rover-owned reverse until it finishes. User input
    // still reaches roverd, which decides whether to execute it.
    if ((type === 'drive' || type === 'motors') && !docking.isUndocking(record)) {
      /*
        Role is supplied at the command boundary because telemetry does not
        identify the operator who produced the active motor intent. Admin and
        lockdown commands therefore enter the service explicitly bypassed;
        they are recorded for status visibility but are never scaled, blocked,
        or countermanded by a later sensor frame.
      */
      payload = overcurrentProtectionService.protectCommand(roverId, type, payload, {
        bypassed: admin,
      });
    }
    const id = docking.intents.has(type)
      ? docking.issueIntent(record, type, payload, socket)
      : issueCommand(roverId, { ...payload, type });
    commandEvents.emit('observation', {
      ts: Date.now(),
      roverId: String(roverId),
      type,
      commandId: id,
      outcome: 'issued',
      socketId: socket.id,
      // Payloads are omitted deliberately: raw OI, TTS, and maintenance
      // commands can carry arbitrary content. Their structured type/outcome
      // supplies analytics without accidentally persisting secret material.
    });
    logger.info('Queued command', socket.id, roverId, type);
    noteUserIntent(socket, roverId, type, payload);
    reply({ id });
  } catch (err) {
    logger.warn('Command rejected', socket.id, err.message);
    commandEvents.emit('observation', {
      ts: Date.now(),
      roverId: roverId ? String(roverId) : null,
      type: type || 'unknown',
      outcome: 'rejected',
      socketId: socket.id,
      error: err.message,
    });
    reply({ error: err.message });
  }
}

module.exports = { submitCommand };
