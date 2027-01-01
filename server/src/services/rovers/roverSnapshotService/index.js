// Rover Snapshot Service
// Purpose: Composes rover snapshot polling and snapshot socket delivery in one folderized service.
// Scope: Preserves existing rover snapshot events/state exports and startup side effects.
const roverManager = require('../roverManager');
const { createRoverSnapshotPoller } = require('./poller');
const logger = require('../../../globals/logger');
const { registerSnapshotSocketGateway } = require('../../../helpers/snapshotSocketGateway');

const STREAM_INTERVAL_MS = 333;

const poller = createRoverSnapshotPoller({ roverManager });
poller.startAll();

registerSnapshotSocketGateway({
  prefix: 'roverSnapshot',
  label: 'rover snapshots',
  idField: 'roverId',
  logger: logger.child('roverSnapshotSocket'),
  events: poller.roverSnapshotEvents,
  getVisibleIds: (socket) => roverManager.getRosterForSocket(socket).map((rover) => rover.id),
  getStreamIntervalMs: () => STREAM_INTERVAL_MS,
  getCachedState: poller.getRoverSnapshotState,
});

module.exports = {
  roverSnapshotEvents: poller.roverSnapshotEvents,
  getRoverSnapshotState: poller.getRoverSnapshotState,
};
