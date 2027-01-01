// rover Manager
// Purpose: Composes rover-manager policy, lifecycle, sensor, and socket modules into the public service API.
const io = require('../../../globals/io');
const logger = require('../../../globals/logger').child('roverManager');
const { sendAlert } = require('../../notices/alertService');

const overcurrentProtectionService = require('../overcurrentProtectionService');
const { MODES, getMode } = require('../../access/modeManager');
const { isAdmin, isLockdownAdmin, roleEvents } = require('../../access/roleService');
const { publishEvent } = require('../../core/eventBus');
const videoSessions = require('../../media/videoSessions');
const turnService = require('../turnService');
const {
  ALERT_COLOR,
  PRIVATE_AUTO_CLOSE_IDLE_MS,
  PRIVATE_AUTO_CLOSE_TICK_MS,
  DEFAULT_PRIVATE_SAFETY,
} = require('./constants');
const {
  rovers,
  socketToRovers,
  spectatorSockets,
  managerEvents,
  privateButtonStates,
  privateNoUsersSince,
  clearPrivateState,
} = require('./state');
const { normalizePrivateSafety } = require('./mathUtils');
const { createPrivateAccessPolicy } = require('./privateAccess');
const { createPrivateSafety } = require('./privateSafety');
const { createSensorFrameHandler } = require('./sensorPipeline');
const { evaluateDockGuard, stopDockGuard } = require('./dockGuard');
const { handleIdleUndock } = require('./dockProtection');
const { createRoverLifecycle } = require('./roverLifecycle');
const { createRosterLifecycle } = require('./rosterLifecycle');
const { createRoverAccess } = require('./roverAccess');
const { createSpectatorAccess } = require('./spectatorAccess');
const { registerSocketHandlers } = require('./socketHandlers');

const privateAccess = createPrivateAccessPolicy({
  io,
  turnService,
  MODES,
  getMode,
  isAdmin,
  isLockdownAdmin,
  normalizePrivateSafety,
  DEFAULT_PRIVATE_SAFETY,
});

const {
  parsePrivateMeta,
  isPrivateRecord,
  isPrivateOpen,
  getPrivateSafety,
  shouldApplyPrivateSafety,
  shouldApplyPrivateSensorSafety,
  isRoverVisibleToSocket,
  getControlDenialReason,
} = privateAccess;

const roverLifecycle = createRoverLifecycle({
  io,
  rovers,
  socketToRovers,
  managerEvents,
  turnService,
  isAdmin,
  sendAlert,
  ALERT_COLOR,
  getMode,
  getControlDenialReason,
});

const {
  requestControl,
  releaseControl,
  removeRoverDrivers,
  isDriver,
  canDrive,
  getRoversForSocket,
  getPrimaryRoverForSocket,
  canLeaveCurrentRover,
  canSwitchRover,
} = roverLifecycle;

const rosterLifecycle = createRosterLifecycle({
  io,
  logger,
  publishEvent,
  turnService,
  DEFAULT_PRIVATE_SAFETY,
  rovers,
  spectatorSockets,
  managerEvents,
  privateButtonStates,
  clearPrivateState,
  parsePrivateMeta,
  isPrivateRecord,
  isPrivateOpen,
  getPrivateSafety,
  isRoverVisibleToSocket,
  normalizePrivateSafety,
  stopDockGuard,
  getControlDenialReason,
  removeRoverDrivers,
});

const {
  upsertRover,
  removeRover,
  getRoster,
  getRosterForSocket,
  broadcastRoster,
  setNeedsHelp,
  setRoverState,
  handleHostStats,
  canSeeRover,
  canRequestControl,
} = rosterLifecycle;

const { lockRover, setPrivateOpen, setPrivateSafety } = createRoverAccess({
  logger,
  sendAlert,
  publishEvent,
  ALERT_COLOR,
  rovers,
  managerEvents,
  clearPrivateState,
  isPrivateRecord,
  getPrivateSafety,
  normalizePrivateSafety,
  broadcastRoster,
});

const spectatorAccess = createSpectatorAccess({
  io,
  logger,
  rovers,
  spectatorSockets,
  privateNoUsersSince,
  PRIVATE_AUTO_CLOSE_IDLE_MS,
  isPrivateRecord,
  isPrivateOpen,
  isRoverVisibleToSocket,
  setPrivateOpen,
});

const { enableSpectator, disableSpectator, tickPrivateAutoClose } = spectatorAccess;

const { evaluatePrivateSafety, applyPrivateDriveSafety } = createPrivateSafety({
  getPrivateSafety,
  shouldApplyPrivateSafety,
  shouldApplyPrivateSensorSafety,
});
const handleSensorFrame = createSensorFrameHandler({
  isPrivateRecord,
  isPrivateOpen,
  setPrivateOpen,
  evaluatePrivateSafety,
});

managerEvents.on('state', ({ record, previous }) => {
  if (previous?.docked === true && record.roverState?.docked === false) handleIdleUndock(record);
  evaluateDockGuard(record);
});

managerEvents.on('rover', ({ roverId, action }) => {
  /*
    Protection state contains the last motor intent for a specific physical
    rover connection. Removing it with the roster record prevents a reconnect
    from inheriting stale stress, an old administrator bypass, or a neutral
    requirement from the previous connection.
  */
  if (action === 'removed') {
    overcurrentProtectionService.cleanupRover(roverId);
    require('../wheelSpeedService').clear(roverId);
  }
});

function removeSocket(socket) {
  roverLifecycle.removeSocket(socket, disableSpectator);
}

function canReplayRoverId(roverId, socket = null) {
  const record = rovers.get(String(roverId));
  if (!record) return false;
  if (!isPrivateRecord(record)) return true;
  if (isPrivateOpen(record)) return true;
  return socket ? isRoverVisibleToSocket(record, socket) : false;
}

roleEvents.on('change', ({ socket, role }) => {
  if (role === 'spectator') {
    enableSpectator(socket);
  } else {
    disableSpectator(socket);
  }
});

registerSocketHandlers({
  io,
  logger,
  MODES,
  ALERT_COLOR,
  getMode,
  isAdmin,
  isLockdownAdmin,
  sendAlert,
  videoSessions,
  rovers,
  isPrivateRecord,
  isRoverVisibleToSocket,
  tickPrivateAutoClose,
  removeSocket,
  enableSpectator,
  getRosterForSocket,
  canRequestControl,
  canSwitchRover,
  getRoversForSocket,
  requestControl,
  releaseControl,
  managerEvents,
  setPrivateOpen,
  lockRover,
  setPrivateSafety,
});

setInterval(tickPrivateAutoClose, PRIVATE_AUTO_CLOSE_TICK_MS);

module.exports = {
  stopDockGuard,
  upsertRover,
  removeRover,
  lockRover,
  setPrivateOpen,
  setPrivateSafety,
  getRoster,
  getRosterForSocket,
  broadcastRoster,
  setNeedsHelp,
  setRoverState,
  handleHostStats,
  handleSensorFrame,
  requestControl,
  releaseControl,
  removeSocket,
  isDriver,
  canDrive,
  enableSpectator,
  disableSpectator,
  rovers,
  managerEvents,
  getRoversForSocket,
  getPrimaryRoverForSocket,
  canLeaveCurrentRover,
  canSeeRover,
  canRequestControl,
  applyPrivateDriveSafety,
  canReplayRoverId,
};
