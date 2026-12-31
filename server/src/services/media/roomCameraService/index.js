// Room Camera Service
// Purpose: Composes room camera catalog, snapshot streaming, and socket delivery in one service folder.
// Scope: Exposes the existing room-camera public API while preserving side-effect startup behavior.
const { loadFromConfig, getRoomCameras, roomCameraEvents } = require('./catalog');
const { createSnapshotEngine } = require('./snapshotEngine');
const logger = require('../../../globals/logger');
const { registerSnapshotSocketGateway } = require('../../../helpers/snapshotSocketGateway');
const { loadConfig, registerConfigurationHandler } = require('../../../configuration');

let enabled = false;
let streamIntervalMs = 2000;

const snapshotEngine = createSnapshotEngine({ getRoomCameras, roomCameraEvents });
function applyRoomCameraConfig(roomCameraConfig = {}) {
  enabled = Boolean(roomCameraConfig.enabled);
  streamIntervalMs = roomCameraConfig.streamIntervalMs ?? 2000;
  // Loading an empty catalog on disable causes the snapshot engine's existing
  // update listener to close every stream and timer without unregistering the
  // stable browser gateway.
  loadFromConfig(enabled ? roomCameraConfig : { cameras: [] });
}

registerSnapshotSocketGateway({
  prefix: 'roomCamera',
  label: 'room camera',
  idField: 'roomCameraId',
  logger: logger.child('roomCameraSocket'),
  events: snapshotEngine.roomCameraStreamEvents,
  getVisibleIds: () => getRoomCameras().map((camera) => camera.id),
  getStreamIntervalMs: () => streamIntervalMs,
});

applyRoomCameraConfig(loadConfig().roomCameras || {});
registerConfigurationHandler('roomCameras', applyRoomCameraConfig);

module.exports = {
  getRoomCameras,
  roomCameraEvents,
  getRoomCameraState: snapshotEngine.getRoomCameraState,
};
