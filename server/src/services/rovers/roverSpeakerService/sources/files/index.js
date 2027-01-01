const speaker = require('../..');
const { randomUUID } = require('node:crypto');
const EventEmitter = require('events');
const io = require('../../../../../globals/io');
const { watchInputAccess, onInputRequest } = require('../../inputAccess');
const { MAX_UPLOAD_BYTES } = require('./uploadLimits');

const filePlaybackEvents = new EventEmitter();
const inputs = new Map();

function getFilePlaybackState() {
  return Object.fromEntries([...inputs].map(([id, input]) => [id, { name: input.name, analyzing: !input.ready }]));
}

function stop(input) {
  if (inputs.get(input.id) !== input) return;
  inputs.delete(input.id);
  speaker.send('filesStop', input.id, input.token);
  filePlaybackEvents.emit('change');
}

io.on('connection', socket => {
  onInputRequest(socket, 'roverFile:play', async (id, payload) => {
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
    const input = { id, owner: socket.id, token: randomUUID(), name: String(payload.name || 'Audio file').slice(0, 255) };
    inputs.set(id, input);
    try { await speaker.request('filesPlay', id, input.token, format, upload); }
    catch (error) { stop(input); throw error; }
    filePlaybackEvents.emit('change');
  });
  onInputRequest(socket, 'roverFile:stop', id => {
    const input = inputs.get(id);
    if (!input) return;
    if (input.owner !== socket.id) throw new Error('Audio file is owned by another session');
    stop(input);
  }, { requireAccess: false });
});

watchInputAccess(inputs, stop, 'rover.play-audio-file');
speaker.events.on('fileReady', ({ id, token }) => {
  const input = inputs.get(id);
  if (input?.token !== token) return;
  input.ready = true;
  filePlaybackEvents.emit('change');
});
speaker.events.on('fileError', ({ id, token, reason }) => {
  const input = inputs.get(id);
  if (input?.token === token) io.to(input.owner).emit('roverFile:error', { roverId: id, reason });
});
speaker.events.on('inputClosed', ({ kind, id, token }) => {
  const input = inputs.get(id);
  if (kind === 'files' && input?.token === token) stop(input);
});
speaker.events.on('exit', () => {
  for (const input of inputs.values()) stop(input);
});

module.exports = { filePlaybackEvents, getFilePlaybackState };
