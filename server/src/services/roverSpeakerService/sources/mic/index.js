const { spawn } = require('child_process');
const { createPcmLimiter } = require('../../../../helpers/pcmLimiter');
const EventEmitter = require('events');
const io = require('../../../../globals/io');
const { attach, FRAME_BYTES, registerSourceChannel } = require('../..');
const { watchInputAccess, onInputRequest } = require('../../inputAccess');
const { randomUUID } = require('crypto');
const { PUBLIC_MEDIA_PREFIX } = require('../../../mediaMtxService/proxy');
const videoSessions = require('../../../videoSessions');
const logger = require('../../../../globals/logger').child('roverMicService');

const mixerChannel = registerSourceChannel({ id: 'mic', label: 'Rover mic', defaultGainDb: 0 });
const micEvents = new EventEmitter();
const inputs = new Map();

function getMicState() {
  return Object.fromEntries([...inputs].map(([id, input]) => [id, input.process ? 'connected' : 'connecting']));
}

function stop(input) {
  if (inputs.get(input.id) !== input) return;
  inputs.delete(input.id);
  input.detach?.();
  input.process?.kill();
  if (input.token) videoSessions.revokeSession(input.token);
  for (const mediaSessionId of input.mediaSessionIds) {
    fetch(`http://127.0.0.1:9997/v3/webrtcsessions/kick/${encodeURIComponent(mediaSessionId)}`, {
      method: 'POST',
      signal: AbortSignal.timeout(1500),
    }).catch(error => logger.warn('Could not close WHIP input', { roverId: input.id, error: error.message }));
  }
  micEvents.emit('change');
}

function connect(input) {
  const url = `rtsp://127.0.0.1:8554/${encodeURIComponent(input.pathId)}`;
  let buffer = Buffer.alloc(0);
  const limitPcm = createPcmLimiter({ levelDb: -20 });
  input.detach = attach(input.id, {
    channel: mixerChannel,
    readFrame() {
      if (buffer.length < FRAME_BYTES) return null;
      const frame = buffer.subarray(0, FRAME_BYTES);
      buffer = buffer.subarray(FRAME_BYTES);
      return limitPcm(frame);
    },
    close() { stop(input); },
  });
  const child = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'warning', '-rtsp_transport', 'tcp', '-timeout', '5000000',
    '-probesize', '32', '-analyzeduration', '1', '-i', url, '-vn', '-ac', '1', '-ar', '16000',
    '-c:a', 'pcm_s16le', '-flush_packets', '1', '-f', 's16le', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  input.process = child;
  const warn = error => logger.warn('Mic decoder', { roverId: input.id, error: String(error).trim() });
  child.on('error', warn);
  child.stderr.on('data', warn);
  child.stdout.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    const excess = buffer.length - FRAME_BYTES * 4;
    if (excess > 0) buffer = buffer.subarray(excess + (excess % 2));
  });
  child.once('close', () => stop(input));
  micEvents.emit('change');
}

io.on('connection', socket => {
  const owned = (id, token) => {
    const input = inputs.get(id);
    return input?.owner === socket.id && input.token === token ? input : null;
  };
  onInputRequest(socket, 'roverMic:start', id => {
    if (inputs.has(id)) stop(inputs.get(id));
    const pathId = id + '-speaker-mic-' + randomUUID();
    const token = videoSessions.createSession(socket, { type: 'roverMic', id: pathId });
    inputs.set(id, { id, owner: socket.id, pathId, token, mediaSessionIds: new Set() });
    micEvents.emit('change');
    return { token, whipUrl: `${PUBLIC_MEDIA_PREFIX}/${encodeURIComponent(pathId)}/whip` };
  });
  onInputRequest(socket, 'roverMic:ready', (id, { token }) => {
    const input = owned(id, token);
    if (!input) throw new Error('Mic session expired');
    if (input.process) return;
    try { connect(input); }
    catch (error) { stop(input); throw error; }
  });
  onInputRequest(socket, 'roverMic:stop', (id, { token }) => {
    const input = owned(id, token);
    if (input) stop(input);
  }, { requireAccess: false });
});

watchInputAccess(inputs, stop);

function trackMicSession(token, mediaSessionId) {
  if (!mediaSessionId) return;
  for (const input of inputs.values()) {
    if (input.token === token) {
      input.mediaSessionIds.add(mediaSessionId);
      return;
    }
  }
}

module.exports = { micEvents, getMicState, trackMicSession };
