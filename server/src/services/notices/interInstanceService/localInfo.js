// Builds what other servers may see of this one: public rovers, users, room cameras and socials.
const io = require('../../../globals/io');
const { loadConfig, getFeatureFlags } = require('../../../configuration');
const { getConfiguredSocials } = require('../../core/sessionService/configuration');
const { getMode, MODES } = require('../../access/modeManager');
const roverManager = require('../../rovers/roverManager');
const { getTurnQueues, getActiveDrivers } = require('../../rovers/turnService');
const { buildRoverTurn } = require('../../rovers/turnService/display');
const { getRoomCameras, getRoomCameraState } = require('../../media/roomCameraService');
const { getRoverSnapshotState } = require('../../rovers/roverSnapshotService');
const { getRole } = require('../../access/roleService');
const { getNickname } = require('../../access/nicknameService');
const { buildPublicUrl, publicProfile } = require('./profile');

function publicMediaBlocked() {
  return getMode() === MODES.LOCKDOWN;
}

function buildUserEntry(socket) {
  const primaryRover = roverManager.getPrimaryRoverForSocket(socket.id);
  return {
    socketId: socket.id,
    userId: socket?.data?.userId || null,
    nickname: getNickname(socket) || null,
    role: getRole(socket),
    roverId: primaryRover || null,
  };
}

function addRoverSnapshotLinks(rover) {
  const id = String(rover?.id || '').trim();
  if (!id) return rover;
  const state = getRoverSnapshotState(id);
  const latestUrl = buildPublicUrl(`/api/inter-instance/rover-snapshots/${encodeURIComponent(id)}/latest`);
  if (!latestUrl) return rover;
  return {
    ...rover,
    snapshots: {
      latestUrl,
      updatedAt: state?.ts || null,
      error: state?.error || null,
    },
  };
}

function buildRoomCameraInfo(camera) {
  const state = getRoomCameraState(camera.id);
  const snapshotUrl = buildPublicUrl(`/api/inter-instance/room-cameras/${encodeURIComponent(camera.id)}/snapshot`);
  /*
    Room camera config can point at private LAN URLs. The inter-instance payload
    advertises this server's public snapshot endpoint instead, so remote clients
    do not learn or depend on the local camera's internal address.
  */
  return {
    id: camera.id,
    name: camera.name,
    description: camera.description || null,
    snapshotUrl,
    updatedAt: state?.ts || null,
    error: state?.error || null,
  };
}

function isClosedPrivateRover(rover) {
  return Boolean(rover?.private?.enabled && !rover?.private?.open);
}

function getPublicRoster() {
  return roverManager
    .getRoster()
    /*
      Closed private rovers are intentionally absent from the public
      inter-instance contract. If a rover is private and closed, other servers
      should not see its row or receive any derived snapshot URL for it.
    */
    .filter((rover) => !isClosedPrivateRover(rover));
}

function publicRoverIdSet(roster = []) {
  return new Set(roster.map((rover) => String(rover?.id || '')).filter(Boolean));
}

function filterPublicUsers(users = [], publicIds) {
  const visible = publicIds instanceof Set ? publicIds : new Set();
  /*
    A user's current rover id is also part of the public inter-instance surface.
    If that rover is not in the public roster, scrub only that association while
    leaving the rest of the public user entry intact for normal queue display.
  */
  return users.map((user) => {
    const roverId = user?.roverId ? String(user.roverId) : '';
    if (!roverId || visible.has(roverId)) return user;
    return { ...user, roverId: null };
  });
}

function buildLocalInfo() {
  const mode = getMode();
  const lockdown = publicMediaBlocked();
  /*
    Build every configuration-derived part of one public response from the
    same immutable revision. Besides preventing a revision change from mixing
    feature flags with newer social links, this supplies the explicit snapshot
    required by getConfiguredSocials instead of relying on the removed legacy
    global configuration object.
  */
  const config = loadConfig();
  const features = getFeatureFlags(config);
  const publicRoster = getPublicRoster();
  const publicIds = publicRoverIdSet(publicRoster);
  const roster = publicRoster.map((rover) => (lockdown ? rover : addRoverSnapshotLinks(rover)));
  const users = filterPublicUsers(Array.from(io.sockets.sockets.values()).map(buildUserEntry), publicIds);
  const turnQueues = getTurnQueues();
  const activeDrivers = getActiveDrivers();
  const roomCameras = lockdown || !features.roomCameras ? [] : getRoomCameras().map(buildRoomCameraInfo);
  return {
    instance: {
      ...publicProfile(),
      mode,
      open: mode !== MODES.RESTRICTED && mode !== MODES.ADMIN && mode !== MODES.LOCKDOWN,
      features,
      updatedAt: Date.now(),
    },
    // Only public roster entries reach the builder; queue metadata follows the
    // same visibility boundary instead of creating separate orphan queue rows.
    roster: roster.map((rover) => ({
      ...rover,
      turn: buildRoverTurn({ rover, mode, socketId: null, turnInfo: turnQueues[rover.id], activeDriverId: activeDrivers[rover.id], users }),
    })),
    users,
    roomCameras,
    socials: features.socials ? getConfiguredSocials(config) : [],
  };
}

module.exports = { buildLocalInfo, getPublicRoster, publicMediaBlocked };
