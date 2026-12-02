const { spawn } = require('child_process');
const { createPcmLimiter } = require('../../../../helpers/pcmLimiter');
const EventEmitter = require('events');
const io = require('../../../../globals/io');
const { attach, FRAME_BYTES, registerSourceChannel } = require('../..');
const { watchInputAccess, onInputRequest } = require('../../inputAccess');
const { MAX_UPLOAD_BYTES } = require('./uploadLimits');
const logger = require('../../../../globals/logger').child('roverFilePlaybackService');

const mixerChannel = registerSourceChannel({ id: 'files', label: 'Audio files', defaultGainDb: 0 });
const filePlaybackEvents = new EventEmitter();
const inputs = new Map();

function getFilePlaybackState() {
  return Object.fromEntries([...inputs].map(([id, input]) => [id, { name: input.name }]));
}

function stop(input) {
  if (inputs.get(input.id) !== input) return;
  inputs.delete(input.id);
  input.detach?.();
  input.process?.kill();
  filePlaybackEvents.emit('change');
}

io.on('connection', socket => {
  onInputRequest(socket, 'roverFile:play', (id, payload) => {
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
    if (inputs.has(id)) stop(inputs.get(id));
    const input = { id, owner: socket.id, name: String(payload.name || 'Audio file').slice(0, 255) };
    inputs.set(id, input);
    const limitPcm = createPcmLimiter();
    try {
      input.detach = attach(id, {
        channel: mixerChannel,
        readFrame() {
          const frame = input.process.stdout.read(FRAME_BYTES);
          if (!frame && input.process.stdout.readableEnded) stop(input);
          return frame && limitPcm(frame);
        },
        close() { stop(input); },
      });
      const child = spawn('ffmpeg', [
        '-hide_banner', '-loglevel', 'warning', '-protocol_whitelist', 'pipe', '-f', format, '-i', 'pipe:0',
        '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-flush_packets', '1', '-f', 's16le', 'pipe:1',
      ], { stdio: ['pipe', 'pipe', 'pipe'] });
      input.process = child;
      const warn = error => logger.warn('Audio file decoder', { roverId: id, error: String(error).trim() });
      child.stderr.on('data', warn);
      child.stdin.on('error', warn);
      child.on('error', warn);
      child.once('close', code => { if (code !== 0) stop(input); });
      child.stdin.end(upload);
    } catch (error) {
      stop(input);
      throw error;
    }
    filePlaybackEvents.emit('change');
  });
  onInputRequest(socket, 'roverFile:stop', id => {
    const input = inputs.get(id);
    if (!input) return;
    if (input.owner !== socket.id) throw new Error('Audio file is owned by another session');
    stop(input);
  }, { requireAccess: false });
});

watchInputAccess(inputs, stop);

module.exports = { filePlaybackEvents, getFilePlaybackState };
