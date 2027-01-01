// Command Issuer
// Purpose: Puts a command on the rover's connection, whoever it came from, and matches up its acknowledgement.
const { v4: uuidv4 } = require('uuid');
const EventEmitter = require('events');
const roverManagement = require('../roverManagementService');
const roverManager = require('../roverManager');
const logger = require('../../../globals/logger').child('commandService');
const overcurrentProtectionService = require('../overcurrentProtectionService');
const { getCommandMotionMagnitude } = require('./driverActivity');
const { isLaserBlockedByRoomLights } = require('./laserLock');
const { observeCommand } = require('./recording');

// Command observations are intentionally separate from the global event bus.
// Drive and motor commands can run at control-loop frequency, and publishing
// every packet onto the logging event bus would manufacture noise. Optional
// observers can aggregate this emitter without changing command delivery.
const commandEvents = new EventEmitter();

const pendingCommands = new Map(); // id -> { roverId, ts, type }
const driveCooldowns = new Map(); // roverId -> blockedUntil

function setDriveCooldown(roverId, durationMs) {
  if (!roverId || !durationMs) return;
  driveCooldowns.set(roverId, Date.now() + durationMs);
}

function isDriveCoolingDown(roverId) {
  return Date.now() < (driveCooldowns.get(roverId) || 0);
}

function issueCommand(roverId, payload) {
  if (['reboot', 'update'].includes(payload?.type)) {
    return roverManagement.issueCommand(roverId, payload);
  }
  const record = roverManager.rovers.get(roverId);
  if (!record || !record.ws) {
    throw new Error('Rover offline');
  }
  if (payload?.type === 'laser' && isLaserBlockedByRoomLights(payload)) {
    throw new Error('Laser disabled while room lights are locked on');
  }
  const id = uuidv4();
  const message = { ...payload, id };
  if (payload.type === 'horn') {
    observeCommand({ phase: 'dispatched', roverId, commandId: id, command: payload });
    require('../roverSpeakerService').request('horn', roverId, payload.horn)
      .catch((error) => logger.warn('Horn request failed', roverId, error.message));
    return id;
  }
  record.ws.send(JSON.stringify(message));
  observeCommand({ phase: 'dispatched', roverId, commandId: id, command: payload });
  pendingCommands.set(id, { roverId, ts: Date.now(), type: payload.type });
  logger.info('Issued command', roverId, payload.type, id);
  return id;
}

/*
  The protection service owns decisions about when a held command must be
  resent at a lower output. Injecting this raw transport function keeps those
  resends on the same rover websocket path as every other server command while
  avoiding a circular dependency from the protection service back into this
  socket-facing module.
*/
overcurrentProtectionService.configureCommandIssuer((roverId, payload) => {
  if (isDriveCoolingDown(roverId) && getCommandMotionMagnitude(payload?.type, payload) > 0) {
    /*
      Private-rover and dock safety own the existing command cooldown map. A
      rate-limited protection resend must respect those independent systems;
      otherwise this new service could restart drive or brushes immediately
      after an unrelated safety feature deliberately stopped them. Returning
      false tells the protection service to retry after the cooldown instead of
      recording an output that never reached the rover.
    */
    return false;
  }
  issueCommand(roverId, payload);
  return true;
});

function handleAck(msg, roverId) {
  const pending = pendingCommands.get(msg.id);
  if (!pending || pending.roverId !== roverId) return;
  pendingCommands.delete(msg.id);
  observeCommand({ phase: 'acknowledged', roverId: pending.roverId, commandId: msg.id, acknowledgement: msg });
  logger.info('Command acknowledged', pending.roverId, pending.type, msg.status);
  commandEvents.emit('observation', {
    ts: Date.now(),
    roverId: pending.roverId,
    type: pending.type,
    commandId: msg.id,
    outcome: msg.error ? 'failed' : 'acknowledged',
    latencyMs: Date.now() - pending.ts,
    status: msg.status || 'ok',
    error: msg.error || null,
  });
}

module.exports = { issueCommand, handleAck, setDriveCooldown, isDriveCoolingDown, commandEvents };
