// Builds the session snapshot each browser receives. Everything a page shows about
// the server comes from this one payload, already filtered to what the user may see.
const io = require('../../../globals/io');
const { getFeatureFlags } = require('../../../configuration');
const { getRole, isAdmin } = require('../../access/roleService');
const { getOperatingMode } = require('../../access/operatingModeService');
const { getMode } = require('../../access/modeManager');
const roverManager = require('../../rovers/roverManager');
const assignmentService = require('../../rovers/assignmentService');
const { getActiveDrivers, getTurnQueues, canDrive } = require('../../rovers/turnService');
const { buildRoverTurn } = require('../../rovers/turnService/display');
const { getRoomAudioStreams } = require('../../media/roomAudioService');
const { getRoomCameras } = require('../../media/roomCameraService');
const {
  getPublicState: getPtzCameraState,
  getOperatingModeDisplay,
  countControllableUsers,
} = require('../../media/ptzCameraService');
const { getState: getHomeAssistantState } = require('../../home/homeAssistantService');
// Publish activities separately so room-control consumers cannot operate them.
const { getState: getActivityState } = require('../../home/homeAssistantActivitiesService');
const { isEnabled: isGreenModeEnabled } = require('../../home/greenModeService');
const { getState: getNeatoState } = require('../../home/neatoService');
const { getState: getLiftState } = require('../../home/liftService');
const { getState: getBalanceBoardState } = require('../../home/balanceBoardService');
const { getVoteStatus: getOverseerVoteStatus } = require('../../chat/overseerControlService');
const { getNickname } = require('../../access/nicknameService');
const { getModerationStateForSocket, getIdentitySummary } = require('../../access/verificationService');
const { getStateForSocket: getPrivateRoverAccessStateForSocket } = require('../../access/privateRoverAccessRequestService');
const { getReplayState, getReplaySources } = require('../../media/replayEngineV2');
const { getHealthSnapshot } = require('../../admin/healthService');
const { getGlobalObjective } = require('../../notices/globalObjectiveService');
const { getCapabilities: getTtsCapabilities } = require('../../chat/ttsService');
const { getAdminReason } = require('../../notices/adminReasonService');
const { getSocketIp, isLocalNetwork } = require('../../../helpers/ipResolver');
const {
  getBandwidthSavingsPolicy,
  shouldUseSnapshotsForNonTurnVideo,
} = require('../../../helpers/bandwidthSavings');
const { getSocketAccess, canUse } = require('../../access/identityService');
const { getSourceChannels } = require('../../rovers/roverSpeakerService/sourceMixer');
const { getMicState } = require('../../rovers/roverSpeakerService/sources/mic');
const { getFilePlaybackState } = require('../../rovers/roverSpeakerService/sources/files');
const { getSstvState } = require('../../rovers/roverSpeakerService/sources/sstv');
const { getButtonBoxState } = require('../../home/buttonBoxService');
const { getState: getInterInstanceState } = require('../../notices/interInstanceService');
const {
  getServerTimezone,
  getConfiguredSessionSocials,
  getDriverAd,
} = require('./constants');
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
    canViewSpectatorMedia: local || granted,
  };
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
  const overseerVote = getOverseerVoteStatus();
  const features = getFeatureFlags();
  const userEntries = Array.from(io.sockets.sockets.values())
    .map((sock) => buildUserEntry(sock))
    .filter(Boolean);
  const controllableUserCount = countControllableUsers();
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
    mode: getMode(socket),
    serverMode: getMode(),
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
        mode: getMode(socket),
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
    roverSstv: getSstvState(),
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

module.exports = { buildSession };
