// session Service
// Purpose: Defines the session Service module and the helpers/state used by this service unit.
// Scope: Keeps runtime behavior unchanged while isolating responsibilities into a clear module boundary.
const io = require('../../globals/io');
const logger = require('../../globals/logger').child('sessionService');
const { getFeatureFlags, configurationEvents } = require('../../configuration');
const { getRole, isAdmin, roleEvents } = require('../roleService');
const { getOperatingMode, setOperatingMode, operatingModeEvents } = require('../operatingModeService');
const { restrictedSiteBlocked, getMode, modeEvents } = require('../modeManager');
const roverManager = require('../roverManager');
const { managerEvents } = roverManager;
const assignmentService = require('../assignmentService');
const { getActiveDrivers, getTurnQueues, canDrive, turnEvents } = require('../turnService');
const { buildRoverTurn } = require('../turnService/display');
const { getRoomAudioStreams, roomAudioEvents } = require('../roomAudioService');
const { getRoomCameras, roomCameraEvents } = require('../roomCameraService');
const {
  getPublicState: getPtzCameraState,
  getOperatingModeDisplay,
  getParticipantSocketIds,
  ptzCameraEvents,
} = require('../ptzCameraService');
const { getState: getHomeAssistantState, homeAssistantEvents } = require('../homeAssistantService');
// Publish activities separately so room-control consumers cannot operate them.
const { getState: getActivityState, activityEvents } = require('../homeAssistantActivitiesService');
const { isEnabled: isGreenModeEnabled, greenModeEvents } = require('../greenModeService');
const { getState: getNeatoState, neatoEvents } = require('../neatoService');
const { getState: getLiftState, liftEvents } = require('../liftService');
const { getState: getKinectState, kinectEvents } = require('../kinectService');
const {
  getState: getBalanceBoardState,
  balanceBoardEvents,
} = require('../balanceBoardService');
const { getVoteStatus: getOverseerVoteStatus } = require('../overseerControlService');
const { getNickname, nicknameEvents } = require('../nicknameService');
const {
  getModerationStateForSocket,
  getIdentitySummary,
  verificationEvents,
} = require('../verificationService');
const {
  getStateForSocket: getPrivateRoverAccessStateForSocket,
  requestEvents: privateRoverAccessRequestEvents,
} = require('../privateRoverAccessRequestService');
const { getReplayState, replayEvents, getReplaySources } = require('../replayEngineV2');
const { getHealthSnapshot } = require('../healthService');
const { getGlobalObjective } = require('../globalObjectiveService');
const { getCapabilities: getTtsCapabilities } = require('../ttsService');
const { getAdminReason } = require('../adminReasonService');
const { subscribe } = require('../eventBus');
const { getSocketIp, isLocalNetwork } = require('../../helpers/ipResolver');
const {
  getBandwidthSavingsPolicy,
  shouldUseSnapshotsForNonTurnVideo,
} = require('../../helpers/bandwidthSavings');
const {
  getSocketAccess, canUse,
} = require('../identityService');
const { getSourceChannels, sourceGainEvents } = require('../roverSpeakerService/sourceMixer');
const { getMicState, micEvents } = require('../roverSpeakerService/sources/mic');
const { getFilePlaybackState, filePlaybackEvents } = require('../roverSpeakerService/sources/files');
const { getButtonBoxState } = require('../buttonBoxService');
const { getState: getInterInstanceState, interInstanceEvents } = require('../interInstanceService');
const {
  getServerTimezone,
  getConfiguredSessionSocials,
  getDriverAd,
  ACTIVITY_SYNC_COOLDOWN_MS,
  GPIO_TOGGLE_SYNC_COOLDOWN_MS,
} = require('./constants');
const { createSessionPatch } = require('./patch');
const { getState, setState } = require('./state');
const {
  filterVisibleRoverId,
  filterActiveDriversForSocket,
  filterTurnQueuesForSocket,
} = require('./filters');

function buildBandwidthSavingsSessionState(socket, controllableUserCount = 0) {
  const policy = getBandwidthSavingsPolicy();
  const local = isLocalNetwork(getSocketIp(socket));
  const granted = canUse(socket, 'spectator.external-access');
  return {
    ...policy,
    nonTurnVideo: {
      ...policy.nonTurnVideo,
      controllableUserCount,
      snapshotsActive: shouldUseSnapshotsForNonTurnVideo({ controllableUserCount }),
    },
    /*
      These derived fields let browser routes make clear UI choices without
      re-implementing IP/admin/grant logic. The server still enforces the same
      decisions in auth and video services, so the UI remains advisory only.
    */
    externalSpectatorGranted: granted,
    canUseExternalSpectatorAccess: local || granted,
  };
}

function countControllableUsers(userEntries = []) {
  const ids = new Set();
  const ptzParticipants = new Set(getParticipantSocketIds());
  userEntries.forEach((entry) => {
    const role = String(entry?.role || '');
    if (role === 'spectator') return;
    const socketId = String(entry?.socketId || '').trim();
    const roverId = String(entry?.roverId || '').trim();
    if (socketId && (roverId || ptzParticipants.has(socketId))) ids.add(socketId);
  });
  return ids.size;
}

function buildUserEntry(socket) {
  if (!socket) return null;
  const role = getRole(socket);
  const assignment = assignmentService.describeAssignment(socket.id);
  const primaryRover = roverManager.getPrimaryRoverForSocket(socket.id);
  /*
    assignmentService owns automatic placement policy, while roverManager owns
    actual control membership. Validate both candidate indexes before exposing
    presence because neither cached direction is authoritative without the
    physical rover record agreeing that this socket is one of its drivers.
  */
  const verifiedPrimaryRover = primaryRover
    && roverManager.isDriver(primaryRover, socket)
    ? primaryRover
    : null;
  const verifiedAssignmentRover = assignment?.roverId
    && roverManager.isDriver(assignment.roverId, socket)
    ? assignment.roverId
    : null;
  return {
    socketId: socket.id,
    userId: socket?.data?.userId || null,
    nickname: getNickname(socket) || null,
    role,
    operatingMode: getOperatingMode(socket),
    operatingModeDisplay: getOperatingModeDisplay(socket.id),
    roverId: verifiedPrimaryRover || verifiedAssignmentRover || null,
  };
}

function buildSession(socket) {
  if (restrictedSiteBlocked(socket)) {
    return {
      socketId: socket.id, role: getRole(socket), mode: getMode(),
      restrictedSiteBlocked: true, permissions: {}, access: getSocketAccess(socket).filter(p => p.key === 'site.restricted-access'),
      identity: getIdentitySummary(socket), moderation: getModerationStateForSocket(socket),
      adminReason: getAdminReason(), timezone: getServerTimezone(), roster: [], users: [],
    };
  }
  const overseerVote = getOverseerVoteStatus();
  const features = getFeatureFlags();
  const userEntries = Array.from(io.sockets.sockets.values())
    .map((sock) => buildUserEntry(sock))
    .filter(Boolean);
  const controllableUserCount = countControllableUsers(userEntries);
  const users = userEntries.map((entry) => ({
    ...entry,
    roverId: filterVisibleRoverId(socket, entry.roverId),
  }));
  const roster = roverManager.getRosterForSocket(socket);
  const assignment = assignmentService.describeAssignment(socket?.id || '');
  /*
    Visibility alone is insufficient here: a reconnected rover can be visible
    before a stale assignment map has recreated actual driver membership. The
    session contract consumed by every UI surface must require both visibility
    and roverManager's authoritative membership check.
  */
  const verifiedAssignmentRover = assignment?.roverId
    && roverManager.isDriver(assignment.roverId, socket)
    ? assignment.roverId
    : null;
  const assignmentRoverId = filterVisibleRoverId(socket, verifiedAssignmentRover);
  const activeDrivers = filterActiveDriversForSocket(getActiveDrivers(), socket);
  const turnQueues = filterTurnQueuesForSocket(getTurnQueues(), socket);
  const configuredSocials = getConfiguredSessionSocials();
  const socials = features.socials && configuredSocials.length ? configuredSocials : [];
  return {
    socketId: socket?.id || null,
    role: getRole(socket),
    operatingMode: getOperatingMode(socket),
    canLeaveRover: roverManager.canLeaveCurrentRover(socket).ok,
    mode: getMode(),
    isLocalNetwork: isLocalNetwork(getSocketIp(socket)),
    bandwidthSavings: buildBandwidthSavingsSessionState(socket, controllableUserCount),
    /*
      The configuration system derives this public map from service definitions
      marked as features. A false enabled switch keeps the corresponding UI out
      of navigation and layout without maintaining another feature registry.
    */
    features,
    ttsCapabilities: getTtsCapabilities(),
    roster: roster.map((rover) => ({
      ...rover,
      permissions: { canControl: getRole(socket) !== 'spectator' && canDrive(rover.id, socket) },
      turn: buildRoverTurn({
        rover,
        mode: getMode(),
        socketId: socket?.id,
        turnInfo: turnQueues[rover.id],
        activeDriverId: activeDrivers[rover.id],
        users,
      }),
    })),
    assignment: {
      ...assignment,
      roverId: assignmentRoverId,
      status: assignmentRoverId ? assignment.status : assignment.status === 'waiting' ? 'waiting' : null,
    },
    roomCameras: getRoomCameras(),
    roomAudioStreams: getRoomAudioStreams(socket),
    ptzCamera: getPtzCameraState(socket),
    homeAssistant: getHomeAssistantState(),
    homeAssistantActivities: getActivityState(),
    // Green mode is a server-wide visual feature. It stays separate from Home
    // Assistant state because HA only supplies the generic light operations.
    greenMode: isGreenModeEnabled(),
    neato: getNeatoState(),
    lift: getLiftState(),
    kinect: getKinectState(),
    balanceBoard: getBalanceBoardState(),
    replay: getReplayState(),
    replaySources: getReplaySources(socket),
    health: getHealthSnapshot(),
    globalObjective: getGlobalObjective(),
    adminReason: getAdminReason(),
    users,
    socials,
    /*
      This is intentionally raw, operator-authored HTML. The browser only
      mounts it on the desktop driver page, but keeping it in the ordinary
      session payload makes the server configuration the single source of
      truth and avoids a separate endpoint for one small optional card.
    */
    driverAd: getDriverAd(),
    timezone: getServerTimezone(),
    identity: getIdentitySummary(socket),
    access: getSocketAccess(socket),
    permissions: Object.fromEntries(socket.data.accessCatalog.map(p => [p.key, isAdmin(socket) || p.enabled])),
    moderation: getModerationStateForSocket(socket),
    privateRoverAccess: getPrivateRoverAccessStateForSocket(socket),
    roverMics: getMicState(),
    roverFiles: getFilePlaybackState(),
    speakerSourceChannels: isAdmin(socket) ? getSourceChannels() : null,
    buttonBox: getButtonBoxState(),
    /*
      Inter-instance state is a read-only directory snapshot. It is included in
      session sync because the UI already treats session payloads as the source
      of truth for rovers, queues, and public feature availability.
    */
    interInstances: getInterInstanceState(),
    overseerVote: {
      ...overseerVote,
      preference: typeof socket?.data?.overseerEnabled === 'boolean' ? socket.data.overseerEnabled : true,
    },
  };
}

const publishedSessions = new WeakMap();

function syncSocket(socket, forceSnapshot = false) {
  if (!socket?.connected) return;
  const serialized = JSON.stringify(buildSession(socket));
  const snapshot = JSON.parse(serialized);
  const previous = publishedSessions.get(socket);
  // Reconnecting releases active subscriptions when a live session loses site access.
  if (snapshot.restrictedSiteBlocked && previous && !previous.snapshot.restrictedSiteBlocked) {
    socket.conn.close();
    return;
  }
  const revision = (previous?.revision ?? 0) + 1;

  if (previous && !forceSnapshot) {
    const operations = createSessionPatch(previous.snapshot, snapshot);
    if (!operations.length) return;
    const patch = { revision, operations };
    if (Buffer.byteLength(JSON.stringify(patch)) < Buffer.byteLength(serialized)) {
      previous.snapshot = snapshot;
      previous.revision = revision;
      socket.emit('session:patch', patch);
      return;
    }
  }

  // Each full snapshot starts a fresh 4–6 minute interval for this socket.
  clearTimeout(previous?.timer);
  const timer = setTimeout(() => syncSocket(socket, true), 240_000 + Math.random() * 120_000);
  publishedSessions.set(socket, { snapshot, revision, timer });
  socket.emit('session:sync', snapshot, revision);
}

function syncAll() {
  logger.info('Broadcasting session sync to all sockets');
  io.sockets.sockets.forEach((socket) => syncSocket(socket));
}

io.on('connection', (socket) => {
  socket.on('session:setOperatingMode', async ({ operatingMode } = {}, cb = () => {}) => {
    try {
      cb({ ok: true, ...await setOperatingMode(socket, operatingMode) });
    } catch (err) {
      cb({ error: err.message });
    }
  });
  socket.on('session:resync', () => syncSocket(socket, true));
  socket.once('disconnect', () => {
    clearTimeout(publishedSessions.get(socket)?.timer);
    publishedSessions.delete(socket);
  });
  logger.info('New socket connected', socket.id);
  syncSocket(socket, true);
});

managerEvents.on('sensor', ({ roverId }) => {
  io.sockets.sockets.forEach((socket) => {
    const decision = roverManager.canLeaveCurrentRover(socket);
    if (decision.currentId !== roverId) return;
    if (publishedSessions.get(socket)?.snapshot.canLeaveRover === decision.ok) return;
    syncSocket(socket);
  });
});

operatingModeEvents.on('change', () => syncAll());

roleEvents.on('change', ({ socket }) => {
  if (!socket) return;
  logger.info('Role changed; syncing session', socket.id);
  syncSocket(socket);
});

assignmentService.assignmentEvents.on('update', (socketId) => {
  const socket = io.sockets.sockets.get(socketId);
  if (socket) {
    logger.info('Assignment update; syncing session', socketId);
    syncSocket(socket);
  }
});

modeEvents.on('change', () => {
  logger.info('Mode change detected; syncing all clients');
  syncAll();
});

managerEvents.on('rover', (event = {}) => {
  const state = getState();
  if (event.action === 'headlight' || event.action === 'laser') {
    const now = Date.now();
    const elapsed = now - state.lastGPIOToggleSync;
    if (elapsed >= GPIO_TOGGLE_SYNC_COOLDOWN_MS) {
      setState({ lastGPIOToggleSync: now });
      logger.info('GPIO toggle update; syncing all clients (immediate)');
      syncAll();
      return;
    }
    if (!state.pendingGPIOToggleSync) {
      const delay = GPIO_TOGGLE_SYNC_COOLDOWN_MS - elapsed;
      const timer = setTimeout(() => {
        setState({ lastGPIOToggleSync: Date.now(), pendingGPIOToggleSync: null });
        logger.info('GPIO toggle update; syncing all clients (delayed)');
        syncAll();
      }, delay);
      setState({ pendingGPIOToggleSync: timer });
    }
    return;
  }
  if (state.pendingGPIOToggleSync) {
    clearTimeout(state.pendingGPIOToggleSync);
    setState({ pendingGPIOToggleSync: null });
  }
  logger.info('Rover roster change; syncing all clients');
  syncAll();
});

managerEvents.on('lock', ({ roverId, locked }) => {
  logger.info('Rover lock change', roverId, locked);
  syncAll();
});

managerEvents.on('private', ({ roverId, open }) => {
  logger.info('Private rover visibility change', roverId, open);
  syncAll();
});

managerEvents.on('privateSafety', ({ roverId }) => {
  logger.info('Private rover safety config changed', roverId);
  syncAll();
});

managerEvents.on('help', ({ roverId, needsHelp }) => {
  // HELP is roster state used by several passive UI routes, so every connected
  // socket must receive the transition rather than only the rover's drivers.
  logger.info('Rover help state changed', roverId, needsHelp);
  syncAll();
});

privateRoverAccessRequestEvents.on('change', (event = {}) => {
  logger.info('Private rover access request state changed', event.reason || 'unknown');
  syncAll();
});

// Update the changed driver and anyone whose departure permission depends on them.
managerEvents.on('driver', ({ socketId, roverId }) => {
  io.sockets.sockets.forEach((socket) => {
    if (socket.id === socketId || roverManager.isDriver(roverId, socket)) {
      syncSocket(socket);
    }
  });
});

turnEvents.on('activeDriver', () => {
  logger.info('Active driver change; syncing all clients');
  syncAll();
});
turnEvents.on('queue', (event = {}) => {
  const state = getState();
  const { reason } = event;
  if (reason === 'activity') {
    const now = Date.now();
    const elapsed = now - state.lastActivitySync;
    if (elapsed >= ACTIVITY_SYNC_COOLDOWN_MS) {
      setState({ lastActivitySync: now });
      logger.info('Turn activity; syncing all clients (immediate)');
      syncAll();
      return;
    }
    if (!state.pendingActivitySync) {
      const delay = ACTIVITY_SYNC_COOLDOWN_MS - elapsed;
      const timer = setTimeout(() => {
        setState({ lastActivitySync: Date.now(), pendingActivitySync: null });
        logger.info('Turn activity; syncing all clients (delayed)');
        syncAll();
      }, delay);
      setState({ pendingActivitySync: timer });
    }
    return;
  }
  if (state.pendingActivitySync) {
    clearTimeout(state.pendingActivitySync);
    setState({ pendingActivitySync: null });
  }
  logger.info('Turn queue change; syncing all clients');
  syncAll();
});

roomAudioEvents.on('update', () => syncAll());

roomCameraEvents.on('update', () => {
  logger.info('Room camera change detected; syncing all clients');
  syncAll();
});

ptzCameraEvents.on('change', ({ reason } = {}) => {
  logger.info('PTZ camera state change; syncing all clients', { reason });
  syncAll();
});

// The activity service filters unrelated HA snapshots before requesting a sync.
activityEvents.on('update', () => syncAll());

homeAssistantEvents.on('update', () => {
  logger.info('Home Assistant state change; syncing all clients');
  syncAll();
});

greenModeEvents.on('change', () => {
  logger.info('Green mode change detected; syncing all clients');
  syncAll();
});

homeAssistantEvents.on('status', () => {
  logger.info('Home Assistant status change; syncing all clients');
  syncAll();
});

neatoEvents.on('update', () => {
  logger.info('Neato state change; syncing all clients');
  syncAll();
});

liftEvents.on('update', () => {
  logger.info('Lift state change; syncing all clients');
  syncAll();
});

kinectEvents.on('change', () => {
  logger.info('Kinect state change; syncing all clients');
  syncAll();
});

balanceBoardEvents.on('change', () => {
  // Live weight frames use their own Socket.IO room because they change much
  // faster than the full session. Only connection/status changes reach this
  // listener, keeping session sync inexpensive while the panel stays current.
  logger.info('Balance Board state change; syncing all clients');
  syncAll();
});

replayEvents.on('update', () => {
  logger.info('Replay state updated; syncing all clients');
  syncAll();
});

nicknameEvents.on('change', ({ socketId }) => {
  const socket = socketId ? io.sockets.sockets.get(socketId) : null;
  if (socket) {
    logger.info('Nickname change; syncing session', socketId);
    syncSocket(socket);
  } else {
    syncAll();
  }
});

verificationEvents.on('change', ({ socketId } = {}) => {
  if (socketId) {
    const socket = io.sockets.sockets.get(socketId);
    if (socket) {
      syncSocket(socket);
      return;
    }
  }
  syncAll();
});

subscribe('globalObjective.updated', () => {
  logger.info('Global objective updated; syncing all clients');
  syncAll();
});

subscribe('adminReason.updated', () => {
  logger.info('Admin reason updated; syncing all clients');
  syncAll();
});

subscribe('buttonBox.updated', () => {
  syncAll();
});

sourceGainEvents.on('change', () => {
  for (const socket of io.sockets.sockets.values()) {
    if (isAdmin(socket)) syncSocket(socket);
  }
});

micEvents.on('change', syncAll);
filePlaybackEvents.on('change', syncAll);

interInstanceEvents.on('change', () => {
  syncAll();
});

configurationEvents.on('applied', () => {
  // Feature switches and passive presentation values share the session payload.
  // Broadcast only after all affected service reloads finish so clients never
  // see a new feature map paired with an old service runtime.
  syncAll();
});

module.exports = {
  buildSession,
  syncSocket,
  syncAll,
};
