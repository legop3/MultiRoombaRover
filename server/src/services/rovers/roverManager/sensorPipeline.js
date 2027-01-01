// Decodes each sensor frame, passes it through the services that watch it, and
// sends the result to browsers.
const io = require('../../../globals/io');
const logger = require('../../../globals/logger').child('roverManager');
const { parseSensorFrame, parseSensorJSON } = require('../../../helpers/sensorDecoder');
const dockingService = require('../dockingService');
const overcurrentProtectionService = require('../overcurrentProtectionService');
const wheelSpeedService = require('../wheelSpeedService');
const { PRIVATE_BUTTON_HOLD_MS } = require('./constants');
const { evaluateDockGuard } = require('./dockGuard');
const { rovers, managerEvents, privateButtonStates } = require('./state');

function decodeFrame(roverId, frame) {
  // Rovers that are not Roombas send ready-made values instead of a packet.
  if (frame.sensors) return parseSensorJSON(frame.sensors);
  const decoded = parseSensorFrame(frame.data);
  return decoded && { ...decoded, wheelSpeedsMmPerSecond: wheelSpeedService.processSensorFrame(roverId, decoded) };
}

function noteMovement(record, sensors) {
  const moving = [
    sensors.distanceMm,
    sensors.angleDeg,
    sensors.requestedVelocity,
    sensors.requestedLeftVelocity,
    sensors.requestedRightVelocity,
  ].some((value) => Math.abs(value ?? 0) > 0);
  if (moving) record.lastMovementAt = Date.now();
  const bumps = sensors.bumpsAndWheelDrops;
  if (bumps?.bumpLeft || bumps?.bumpRight) record.lastBumpAt = Date.now();
}

function createSensorFrameHandler({ isPrivateRecord, isPrivateOpen, setPrivateOpen, evaluatePrivateSafety }) {
  // Holding spot, clean and dock together opens or closes a private rover.
  function handlePrivateButtonHold(record, { buttons }) {
    if (!isPrivateRecord(record)) return;
    const roverId = record.id;
    if (!(buttons?.spot && buttons?.clean && buttons?.dock)) {
      privateButtonStates.delete(roverId);
      return;
    }
    const now = Date.now();
    const state = privateButtonStates.get(roverId) || { pressedSince: now, latched: false };
    privateButtonStates.set(roverId, state);
    if (state.latched || now - state.pressedSince < PRIVATE_BUTTON_HOLD_MS) return;
    // One hold toggles once, however long the buttons stay down.
    state.latched = true;
    try {
      setPrivateOpen(roverId, !isPrivateOpen(record), { reason: 'button_hold', tts: true });
    } catch (err) {
      logger.warn('Private button toggle failed', { roverId, error: err.message });
    }
  }

  return function handleSensorFrame(roverId, frame) {
    const record = rovers.get(roverId);
    if (!record) return;
    record.lastSeen = Date.now();
    const decoded = decodeFrame(roverId, frame);
    if (!decoded) return;
    const sensors = { ...decoded, docking: dockingService.snapshot(record) };
    record.lastSensor = { raw: frame, decoded: sensors };
    // This needs the measured wheel speeds, because requested-versus-actual
    // motion is the evidence that distinguishes a transient current spike from a
    // mechanically stalled wheel. It uses server arrival time: Raspberry Pi clocks
    // can differ across the fleet, while command resend throttling is also
    // measured on this server and needs one clock domain.
    const overcurrentProtection = overcurrentProtectionService.processTelemetry(roverId, sensors);
    noteMovement(record, sensors);
    handlePrivateButtonHold(record, sensors);
    evaluatePrivateSafety(record, sensors);
    io.to(record.room).volatile.emit('sensorFrame', { roverId, frame, sensors, overcurrentProtection });
    managerEvents.emit('sensor', {
      roverId,
      roverState: record.roverState,
      sensors,
      batteryState: record.batteryState,
      overcurrentProtection,
    });
    evaluateDockGuard(record);
  };
}

module.exports = { createSensorFrameHandler };
