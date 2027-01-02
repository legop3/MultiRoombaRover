// session Service
// Purpose: Decides which server changes resend session state, and to whom.
// Scope: buildSession.js owns the payload and publisher.js owns delivery.
const io = require('../../../globals/io');
const logger = require('../../../globals/logger').child('sessionService');
const { configurationEvents } = require('../../../configuration');
const { isAdmin, roleEvents } = require('../../access/roleService');
const { setOperatingMode, operatingModeEvents } = require('../../access/operatingModeService');
const { modeEvents } = require('../../access/modeManager');
const roverManager = require('../../rovers/roverManager');
const { managerEvents } = roverManager;
const { assignmentEvents } = require('../../rovers/assignmentService');
const { turnEvents } = require('../../rovers/turnService');
const { roomAudioEvents } = require('../../media/roomAudioService');
const { roomCameraEvents } = require('../../media/roomCameraService');
const { ptzCameraEvents } = require('../../media/ptzCameraService');
const { homeAssistantEvents } = require('../../home/homeAssistantService');
const { activityEvents } = require('../../home/homeAssistantActivitiesService');
const { greenModeEvents } = require('../../home/greenModeService');
const { neatoEvents } = require('../../home/neatoService');
const { liftEvents } = require('../../home/liftService');
const { balanceBoardEvents } = require('../../home/balanceBoardService');
const { nicknameEvents } = require('../../access/nicknameService');
const { verificationEvents } = require('../../access/verificationService');
const { requestEvents: privateRoverAccessRequestEvents } = require('../../access/privateRoverAccessRequestService');
const { replayEvents } = require('../../media/replayEngineV2');
const { subscribe } = require('../eventBus');
const { sourceGainEvents } = require('../../rovers/roverSpeakerService/sourceMixer');
const { micEvents } = require('../../rovers/roverSpeakerService/sources/mic');
const { filePlaybackEvents } = require('../../rovers/roverSpeakerService/sources/files');
const { sstvEvents } = require('../../rovers/roverSpeakerService/sources/sstv');
const { interInstanceEvents } = require('../../notices/interInstanceService');
const { ACTIVITY_SYNC_COOLDOWN_MS, GPIO_TOGGLE_SYNC_COOLDOWN_MS } = require('./constants');
const { syncSocket, syncAll, forgetSocket, getPublishedSnapshot } = require('./publisher');
const { createThrottledSync } = require('./throttledSync');

const gpioToggleSync = createThrottledSync({ cooldownMs: GPIO_TOGGLE_SYNC_COOLDOWN_MS, sync: syncAll });
const turnActivitySync = createThrottledSync({ cooldownMs: ACTIVITY_SYNC_COOLDOWN_MS, sync: syncAll });

io.on('connection', (socket) => {
  socket.on('session:setOperatingMode', async ({ operatingMode } = {}, cb = () => {}) => {
    try {
      cb({ ok: true, ...await setOperatingMode(socket, operatingMode) });
    } catch (err) {
      cb({ error: err.message });
    }
  });
  socket.on('session:resync', () => syncSocket(socket, true));
  socket.once('disconnect', () => forgetSocket(socket));
  logger.info('New socket connected', socket.id);
  syncSocket(socket, true);
});

// ---- Changes everyone can see ----

// Each entry resyncs every browser. The text is what the log says about why.
const SYNC_EVERYONE = [
  [operatingModeEvents, 'change', 'Operating mode change'],
  [modeEvents, 'change', 'Mode change'],
  [managerEvents, 'lock', 'Rover lock change'],
  [managerEvents, 'private', 'Private rover visibility change'],
  [managerEvents, 'privateSafety', 'Private rover safety change'],
  // HELP is roster state used by several passive UI routes, so every connected
  // socket must receive the transition rather than only the rover's drivers.
  [managerEvents, 'help', 'Rover help change'],
  [privateRoverAccessRequestEvents, 'change', 'Private rover access request change'],
  [turnEvents, 'activeDriver', 'Active driver change'],
  [roomAudioEvents, 'update', 'Room audio change'],
  [roomCameraEvents, 'update', 'Room camera change'],
  [ptzCameraEvents, 'change', 'PTZ camera change'],
  // The activity service filters unrelated HA snapshots before requesting a sync.
  [activityEvents, 'update', 'Home Assistant activity change'],
  [homeAssistantEvents, 'update', 'Home Assistant state change'],
  [homeAssistantEvents, 'status', 'Home Assistant status change'],
  [greenModeEvents, 'change', 'Green mode change'],
  [neatoEvents, 'update', 'Neato state change'],
  [liftEvents, 'update', 'Lift state change'],
  // Live weight frames use their own Socket.IO room because they change much
  // faster than the full session. Only connection/status changes reach here.
  [balanceBoardEvents, 'change', 'Balance Board state change'],
  [replayEvents, 'update', 'Replay state change'],
  [micEvents, 'change', 'Rover mic change'],
  [filePlaybackEvents, 'change', 'Rover file playback change'],
  [sstvEvents, 'change', 'Rover SSTV change'],
  [interInstanceEvents, 'change', 'Inter-instance directory change'],
  // Feature switches and passive presentation values share the session payload.
  // 'applied' fires only after all affected service reloads finish, so clients
  // never see a new feature map paired with an old service runtime.
  [configurationEvents, 'applied', 'Configuration change'],
];

for (const [emitter, event, reason] of SYNC_EVERYONE) {
  emitter.on(event, () => {
    logger.info(`${reason}; syncing all clients`);
    syncAll();
  });
}

for (const type of ['globalObjective.updated', 'adminReason.updated', 'buttonBox.updated']) {
  subscribe(type, () => {
    logger.info(`${type}; syncing all clients`);
    syncAll();
  });
}

managerEvents.on('rover', (event = {}) => {
  if (event.action === 'headlight' || event.action === 'laser') {
    gpioToggleSync.request();
    return;
  }
  gpioToggleSync.cancel();
  logger.info('Rover roster change; syncing all clients');
  syncAll();
});

turnEvents.on('queue', ({ reason } = {}) => {
  if (reason === 'activity') {
    turnActivitySync.request();
    return;
  }
  turnActivitySync.cancel();
  logger.info('Turn queue change; syncing all clients');
  syncAll();
});

// ---- Changes that concern particular browsers ----

managerEvents.on('sensor', ({ roverId }) => {
  io.sockets.sockets.forEach((socket) => {
    const decision = roverManager.canLeaveCurrentRover(socket);
    if (decision.currentId !== roverId) return;
    if (getPublishedSnapshot(socket)?.canLeaveRover === decision.ok) return;
    syncSocket(socket);
  });
});

// Update the changed driver and anyone whose departure permission depends on them.
managerEvents.on('driver', ({ socketId, roverId }) => {
  io.sockets.sockets.forEach((socket) => {
    if (socket.id === socketId || roverManager.isDriver(roverId, socket)) {
      syncSocket(socket);
    }
  });
});

roleEvents.on('change', ({ socket }) => {
  if (!socket) return;
  logger.info('Role changed; syncing session', socket.id);
  syncSocket(socket);
});

assignmentEvents.on('update', (socketId) => {
  const socket = io.sockets.sockets.get(socketId);
  if (!socket) return;
  logger.info('Assignment update; syncing session', socketId);
  syncSocket(socket);
});

// These changes name a user when they concern one, and nobody when they are general.
function syncSocketOrAll({ socketId } = {}) {
  const socket = socketId ? io.sockets.sockets.get(socketId) : null;
  if (socket) syncSocket(socket);
  else syncAll();
}
nicknameEvents.on('change', syncSocketOrAll);
verificationEvents.on('change', syncSocketOrAll);

sourceGainEvents.on('change', () => {
  for (const socket of io.sockets.sockets.values()) {
    if (isAdmin(socket)) syncSocket(socket);
  }
});
