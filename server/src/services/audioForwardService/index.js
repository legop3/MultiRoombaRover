const { randomUUID } = require('crypto');
const { spawn } = require('child_process');
const EventEmitter = require('events');
const io = require('../../globals/io');
const logger = require('../../globals/logger').child('audioForwardService');
const { MAX_UPLOAD_BYTES } = require('./uploadLimits');
const { PUBLIC_MEDIA_PREFIX } = require('../mediaMtxService/proxy');
const roverManager = require('../roverManager');
const turnService = require('../turnService');
const { isMuted, isVerified, verificationEvents } = require('../verificationService');
const videoSessions = require('../videoSessions');
const { attach, FRAME_BYTES } = require('../roverSpeakerService');

const audioForwardEvents = new EventEmitter();
const inputs = new Map();

function stateChanged() {
  audioForwardEvents.emit('change');
}

function getAudioForwardState() {
  return Object.fromEntries([...inputs].map(([id, input]) => [id, {
    state: input.process ? 'playing' : 'starting',
    source: input.kind,
    error: null,
    startedAt: input.startedAt,
    updatedAt: input.startedAt,
  }]));
}

function check(socket, id) {
  if (!roverManager.rovers.get(id)?.meta?.media?.audioPlayback?.enabled) throw new Error('Rover speaker unavailable');
  if (!isVerified(socket)) throw new Error('VIP verification required');
  if (isMuted(socket)) throw new Error('Muted');
  if (!roverManager.isDriver(id, socket) || !turnService.canDrive(id, socket)) {
    throw new Error('Only the current driver can play audio');
  }
}

function stop(input) {
  if (inputs.get(input.id) !== input) return;
  inputs.delete(input.id);
  input.detach?.();
  input.process?.kill();
  if (input.token) videoSessions.revokeSession(input.token);
  if (input.mediaSessionId) {
    fetch(`http://127.0.0.1:9997/v3/webrtcsessions/kick/${encodeURIComponent(input.mediaSessionId)}`, {
      method: 'POST',
      signal: AbortSignal.timeout(1500),
    }).catch(error => logger.warn('Could not close WHIP input', { roverId: input.id, error: error.message }));
  }
  stateChanged();
}

function decode(input, args, upload) {
  const child = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'warning', ...args,
    '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-flush_packets', '1', '-f', 's16le', 'pipe:1',
  ], { stdio: [upload ? 'pipe' : 'ignore', 'pipe', 'pipe'] });
  input.process = child;
  const report = error => logger.warn('Forwarding decoder', { roverId: input.id, error: String(error).trim() });
  child.stderr.on('data', report);
  child.on('error', report);
  child.stdin?.on('error', report);
  let liveBuffer = Buffer.alloc(0);
  if (!upload) {
    child.stdout.on('data', chunk => {
      liveBuffer = Buffer.concat([liveBuffer, chunk]);
      const excess = liveBuffer.length - FRAME_BYTES * 4;
      if (excess > 0) liveBuffer = liveBuffer.subarray(excess + (excess % 2));
    });
  } else {
    child.stdin.end(upload);
  }
  child.once('close', code => {
    if (!upload || code !== 0) stop(input);
  });
  input.detach = attach(input.id, {
    readFrame() {
      if (upload) {
        const frame = child.stdout.read(FRAME_BYTES);
        if (!frame && child.stdout.readableEnded) stop(input);
        return frame;
      }
      if (liveBuffer.length < FRAME_BYTES) return null;
      const frame = liveBuffer.subarray(0, FRAME_BYTES);
      liveBuffer = liveBuffer.subarray(FRAME_BYTES);
      return frame;
    },
    close() { stop(input); },
  });
  stateChanged();
}

function replace(id, socket, kind) {
  const current = inputs.get(id);
  if (current) stop(current);
  const input = { id, owner: socket.id, kind, startedAt: Date.now() };
  inputs.set(id, input);
  return input;
}

function recheck(input) {
  if (!input) return;
  const socket = io.sockets.sockets.get(input.owner);
  try {
    if (!socket) throw new Error('Socket disconnected');
    check(socket, input.id);
  } catch {
    stop(input);
  }
}

io.on('connection', socket => {
  function on(event, handler) {
    socket.on(event, (payload = {}, reply = () => {}) => {
      try {
        const id = String(payload.roverId || '').trim();
        check(socket, id);
        reply({ success: true, roverId: id, ...handler(id, payload) });
      } catch (error) {
        reply({ error: error.message });
      }
    });
  }
  on('audio:uploadPlay', (id, payload) => {
    const extension = String(payload.name || '').toLowerCase().split('.').pop();
    const mime = String(payload.mime || '').toLowerCase();
    const formats = {
      mp3: ['audio/mpeg', 'audio/mp3'],
      wav: ['audio/wav', 'audio/x-wav'],
      ogg: ['audio/ogg'],
      flac: ['audio/flac', 'audio/x-flac'],
    };
    const format = Object.keys(formats).find(key => key === extension || formats[key].includes(mime));
    if (!format) throw new Error('Unsupported upload format (allowed: mp3, wav, ogg, flac)');
    const upload = payload.audio;
    if (!Buffer.isBuffer(upload) || !upload.length) throw new Error('Audio upload is empty or invalid');
    if (upload.length > MAX_UPLOAD_BYTES) throw new Error('Audio upload exceeds 128 MiB');
    const input = replace(id, socket, 'upload');
    try { decode(input, ['-protocol_whitelist', 'pipe', '-f', format, '-i', 'pipe:0'], upload); }
    catch (error) { stop(input); throw error; }
  });
  on('audio:micWhipStart', id => {
    const input = replace(id, socket, 'mic-whip');
    const pathId = input.pathId = id + '-speaker-mic-' + randomUUID();
    try {
      input.token = videoSessions.createSession(socket, { type: 'roverMic', id: pathId });
      stateChanged();
      return { pathId, token: input.token, whipUrl: `${PUBLIC_MEDIA_PREFIX}/${encodeURIComponent(pathId)}/whip` };
    } catch (error) { stop(input); throw error; }
  });
  on('audio:micWhipReady', id => {
    const input = inputs.get(id);
    if (input?.owner !== socket.id || input.kind !== 'mic-whip') throw new Error('WHIP session not owned by this client');
    if (input.process) return;
    const url = `rtsp://127.0.0.1:8554/${encodeURIComponent(input.pathId)}`;
    try { decode(input, ['-rtsp_transport', 'tcp', '-timeout', '5000000', '-probesize', '32', '-analyzeduration', '1', '-i', url]); }
    catch (error) { stop(input); throw error; }
  });
  for (const [event, kind] of [['audio:uploadStop', 'upload'], ['audio:micWhipStop', 'mic-whip']]) {
    on(event, id => {
      const input = inputs.get(id);
      if (input?.kind !== kind) return;
      if (input.owner !== socket.id) throw new Error('Audio is owned by another session');
      stop(input);
    });
  }
  socket.on('disconnect', () => {
    for (const input of inputs.values()) if (input.owner === socket.id) stop(input);
  });
});

verificationEvents.on('change', ({ socketId } = {}) => {
  for (const input of inputs.values()) if (input.owner === socketId) recheck(input);
});
roverManager.managerEvents.on('driver', ({ roverId }) => recheck(inputs.get(roverId)));
roverManager.managerEvents.on('rover', ({ roverId, action }) => {
  if (action === 'removed' && inputs.has(roverId)) stop(inputs.get(roverId));
});
turnService.turnEvents.on('activeDriver', ({ roverId }) => recheck(inputs.get(roverId)));

function trackMicSession(token, mediaSessionId) {
  if (!mediaSessionId) return;
  for (const input of inputs.values()) {
    if (input.token === token) {
      input.mediaSessionId = mediaSessionId;
      return;
    }
  }
}

module.exports = { audioForwardEvents, getAudioForwardState, trackMicSession };
