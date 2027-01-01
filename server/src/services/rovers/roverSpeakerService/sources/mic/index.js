const speaker = require('../..');
const EventEmitter = require('events');
const io = require('../../../../../globals/io');
const { watchInputAccess, onInputRequest } = require('../../inputAccess');
const { randomUUID } = require('crypto');
const { PUBLIC_MEDIA_PREFIX } = require('../../../../media/mediaMtxService/proxy');
const videoSessions = require('../../../../media/videoSessions');
const logger = require('../../../../../globals/logger').child('roverMicService');

const micEvents = new EventEmitter();
const inputs = new Map();

function getMicState() {
  return Object.fromEntries([...inputs].map(([id, input]) => [id, input.process ? 'connected' : 'connecting']));
}

function stop(input) {
  if (inputs.get(input.id) !== input) return;
  inputs.delete(input.id);
  speaker.send('micStop', input.id, input.token);
  if (input.token) videoSessions.revokeSession(input.token);
  for (const mediaSessionId of input.mediaSessionIds) {
    fetch(`http://127.0.0.1:9997/v3/webrtcsessions/kick/${encodeURIComponent(mediaSessionId)}`, {
      method: 'POST',
      signal: AbortSignal.timeout(1500),
    }).catch(error => logger.warn('Could not close WHIP input', { roverId: input.id, error: error.message }));
  }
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
  onInputRequest(socket, 'roverMic:ready', async (id, { token }) => {
    const input = owned(id, token);
    if (!input) throw new Error('Mic session expired');
    if (input.process) return;
    try {
      input.starting ??= speaker.request('micPlay', id, token, input.pathId);
      await input.starting;
      if (inputs.get(id) === input) {
        input.process = true;
        micEvents.emit('change');
      }
    }
    catch (error) { stop(input); throw error; }
  });
  onInputRequest(socket, 'roverMic:stop', (id, { token }) => {
    const input = owned(id, token);
    if (input) stop(input);
  }, { requireAccess: false });
});

watchInputAccess(inputs, stop, 'rover.transmit-microphone');
speaker.events.on('inputClosed', ({ kind, id, token }) => {
  const input = inputs.get(id);
  if (kind === 'mic' && input?.token === token) stop(input);
});
speaker.events.on('exit', () => {
  for (const input of inputs.values()) stop(input);
});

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
