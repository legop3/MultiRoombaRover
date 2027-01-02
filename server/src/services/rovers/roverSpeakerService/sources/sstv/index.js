// Sends the latest rover camera snapshot through that rover's speaker as SSTV.
const { randomUUID } = require('node:crypto');
const EventEmitter = require('node:events');
const sharp = require('sharp');
const speaker = require('../..');
const io = require('../../../../../globals/io');
const { getRoverSnapshotState } = require('../../../roverSnapshotService');
const { watchInputAccess, onInputRequest } = require('../../inputAccess');
const { WIDTH, HEIGHT } = require('./imageSize');

// Snapshots normally refresh every second. The last frame stays cached after a
// camera fails, so its age is the only sign that it is no longer current.
const MAX_SNAPSHOT_AGE_MS = 10000;

const sstvEvents = new EventEmitter();
const inputs = new Map();

function getSstvState() {
  return Object.fromEntries([...inputs.keys()].map(id => [id, true]));
}

function stop(input) {
  if (inputs.get(input.id) !== input) return;
  inputs.delete(input.id);
  speaker.send('sstvStop', input.id, input.token);
  sstvEvents.emit('change');
}

io.on('connection', socket => {
  onInputRequest(socket, 'roverSstv:send', async id => {
    const snapshot = getRoverSnapshotState(id);
    if (!snapshot?.frame || Date.now() - snapshot.ts > MAX_SNAPSHOT_AGE_MS) {
      throw new Error('No current camera snapshot');
    }
    if (inputs.has(id)) stop(inputs.get(id));
    const input = { id, owner: socket.id, token: randomUUID() };
    inputs.set(id, input);
    sstvEvents.emit('change');
    try {
      const pixels = await sharp(snapshot.frame)
        .resize(WIDTH, HEIGHT, { fit: 'contain', background: 'black' })
        .removeAlpha().toColourspace('srgb').raw().toBuffer();
      // The driver may have stopped or lost their turn while the image converted.
      if (inputs.get(id) !== input) throw new Error('SSTV transmission cancelled');
      await speaker.request('sstvPlay', id, input.token, pixels);
    } catch (error) {
      stop(input);
      throw error;
    }
  });
  onInputRequest(socket, 'roverSstv:stop', id => {
    const input = inputs.get(id);
    if (!input) return;
    if (input.owner !== socket.id) throw new Error('SSTV transmission is owned by another session');
    stop(input);
  }, { requireAccess: false });
});

watchInputAccess(inputs, stop, 'rover.send-sstv');
speaker.events.on('inputClosed', ({ kind, id, token }) => {
  const input = inputs.get(id);
  if (kind === 'sstv' && input?.token === token) stop(input);
});
speaker.events.on('exit', () => {
  for (const input of inputs.values()) stop(input);
});

module.exports = { sstvEvents, getSstvState };
