// Rover Video Service
// Purpose: Lets admins change a rover's live video bitrate while it streams.
// Scope: Validates the request and forwards a videoBitrate command to roverd,
// which hands it to the running video profile's encoder. The stream, viewers,
// and rover control stay connected; profiles without live support report an error.
const io = require('../../globals/io');
const { isAdmin } = require('../roleService');
const { rovers } = require('../roverManager');
const { issueCommand, commandEvents } = require('../commandService');

// Must match MinVideoBitrate/MaxVideoBitrate in rover/roverd/video_bitrate.go.
const MIN_VIDEO_BITRATE = 100_000;
const MAX_VIDEO_BITRATE = 8_000_000;
const ACK_TIMEOUT_MS = 5000;

const pending = new Map();
commandEvents.on('observation', ({ commandId, status, error }) => {
  if (status) pending.get(commandId)?.(status === 'ok' ? null : error || status);
});

function validateBitrate(bitrate) {
  if (!Number.isInteger(bitrate) || bitrate < MIN_VIDEO_BITRATE || bitrate > MAX_VIDEO_BITRATE) {
    throw new Error(`Expected a bitrate from ${MIN_VIDEO_BITRATE} to ${MAX_VIDEO_BITRATE} bit/s`);
  }
  return bitrate;
}

function setVideoBitrate(roverId, bitrate) {
  validateBitrate(bitrate);
  const record = rovers.get(roverId);
  if (!record?.ws) return Promise.reject(new Error('Rover offline'));
  if (!(record.roverState?.video ?? record.meta?.video)) {
    return Promise.reject(new Error('This rover\'s roverd does not support live bitrate changes'));
  }
  return new Promise((resolve, reject) => {
    const id = issueCommand(roverId, { type: 'videoBitrate', videoBitrate: { bitrate } });
    const timer = setTimeout(() => finish('Rover did not acknowledge the bitrate change'), ACK_TIMEOUT_MS);
    function finish(error) {
      clearTimeout(timer);
      pending.delete(id);
      if (error) reject(new Error(error));
      else resolve();
    }
    pending.set(id, finish);
  });
}

io.on('connection', socket => {
  socket.on('video:setBitrate', async (payload = {}, reply = () => {}) => {
    try {
      if (!isAdmin(socket)) throw new Error('Not authorized');
      await setVideoBitrate(payload.roverId, payload.bitrate);
      reply({ success: true });
    } catch (error) {
      reply({ error: error.message });
    }
  });
});

module.exports = { setVideoBitrate, validateBitrate, MIN_VIDEO_BITRATE, MAX_VIDEO_BITRATE };
