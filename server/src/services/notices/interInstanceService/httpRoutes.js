// The public endpoints other servers and their browsers read.
const { app } = require('../../../globals/http');
const { getRoomCameraState } = require('../../media/roomCameraService');
const { getRoverSnapshotState } = require('../../rovers/roverSnapshotService');
const { isEnabled } = require('./profile');
const { buildLocalInfo, getPublicRoster, publicMediaBlocked } = require('./localInfo');

const INFO_PATH = '/api/inter-instance/info';

function sendJpegState(res, state, missingMessage) {
  if (!state?.frame) {
    res.status(404).json({ error: missingMessage });
    return;
  }
  res.set('Cache-Control', 'no-store');
  res.set('X-Rover-Snapshot-Ts', String(state.ts || ''));
  res.type('jpeg').send(state.frame);
}

app.get(INFO_PATH, (req, res) => {
  if (!isEnabled()) {
    res.status(404).json({ error: 'Inter-instance sharing disabled' });
    return;
  }
  res.set('Cache-Control', 'no-store');
  res.json(buildLocalInfo());
});

app.get('/api/inter-instance/rover-snapshots/:roverId/latest', (req, res) => {
  if (!isEnabled() || publicMediaBlocked()) {
    res.status(404).json({ error: 'Snapshot unavailable' });
    return;
  }
  const roverId = String(req.params.roverId || '');
  const publicRover = getPublicRoster().find((rover) => String(rover.id) === roverId);
  if (!publicRover) {
    /*
      Do not rely on "not advertising the URL" as the privacy boundary. Public
      snapshot hosting must also reject direct requests for closed-private or
      unknown rovers because old URLs, logs, or guesses can outlive roster state.
    */
    res.status(404).json({ error: 'Rover snapshot unavailable' });
    return;
  }
  sendJpegState(res, getRoverSnapshotState(roverId), 'Rover snapshot unavailable');
});

app.get('/api/inter-instance/room-cameras/:cameraId/snapshot', (req, res) => {
  if (!isEnabled() || publicMediaBlocked()) {
    res.status(404).json({ error: 'Snapshot unavailable' });
    return;
  }
  const cameraId = String(req.params.cameraId || '');
  sendJpegState(res, getRoomCameraState(cameraId), 'Room camera snapshot unavailable');
});

module.exports = { INFO_PATH };
