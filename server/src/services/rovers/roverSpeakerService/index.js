const { Worker } = require('node:worker_threads');
const path = require('node:path');
const EventEmitter = require('node:events');
const { rovers, managerEvents } = require('../roverManager');
const { subscribe } = require('../../core/eventBus');
const { registerSourceChannel, getSourceChannels, getSourceGain, sourceGainEvents } = require('./sourceMixer');
const logger = require('../../../globals/logger').child('roverSpeakerService');

const events = new EventEmitter();
const pending = new Map();
let worker;
let sequence = 0;

function send(command, ...args) {
  worker?.postMessage({ command, args });
}

function request(command, ...args) {
  return new Promise((resolve, reject) => {
    if (!worker) return reject(new Error('Rover audio worker unavailable'));
    const requestId = ++sequence;
    pending.set(requestId, { resolve, reject });
    try { worker.postMessage({ command, args, requestId }); }
    catch (error) {
      pending.delete(requestId);
      reject(error);
    }
  });
}

function syncRover(id) {
  const media = rovers.get(id)?.meta?.media?.audioPlayback;
  if (!rovers.get(id)?.ws || !media?.enabled || !media.streamUrl) {
    send('remove', id);
    return;
  }
  try {
    send('ensure', id, `rtsp://127.0.0.1:8554${new URL(media.streamUrl).pathname}`);
    send('warm', id);
  } catch (error) {
    logger.warn('Speaker setup failed', { roverId: id, error: error.message });
  }
}

function syncGains() {
  send('gains', Object.fromEntries(getSourceChannels().map(({ id }) => [id, getSourceGain(id)])));
}

function start() {
  worker = new Worker(path.join(__dirname, 'worker.js'));
  worker.on('message', message => {
    if (message.requestId) {
      const response = pending.get(message.requestId);
      pending.delete(message.requestId);
      if (message.error) response?.reject(new Error(message.error));
      else response?.resolve();
    } else if (message.error) {
      logger.warn('Speaker command failed', { command: message.command, error: message.error });
    } else if (message.event === 'channels') {
      const known = new Set(getSourceChannels().map(({ id }) => id));
      for (const channel of message.channels) if (!known.has(channel.id)) registerSourceChannel(channel);
      syncGains();
    } else if (message.event === 'speech') {
      const { roverId, payload } = message;
      try { require('../commandService').issueCommand(roverId, {
        type: 'tts', tts: { ...payload, serverGenerated: true, speak: true },
      }); } catch (error) {
        logger.warn('Could not notify rover of speech', { roverId, error: error.message });
      }
    } else {
      events.emit(message.event, message);
    }
  });
  worker.on('error', error => logger.warn('Speaker worker failed', error.message));
  worker.once('exit', code => {
    worker = undefined;
    for (const response of pending.values()) response.reject(new Error('Rover audio worker stopped'));
    pending.clear();
    events.emit('exit');
    logger.warn('Speaker worker exited', { code });
    setTimeout(start, 1000).unref();
  });
  worker.unref();
  for (const id of rovers.keys()) syncRover(id);
}

managerEvents.on('rover', ({ roverId, action }) => {
  if (action === 'upsert') syncRover(roverId);
  if (action === 'removed') send('remove', roverId);
});
sourceGainEvents.on('change', syncGains);
subscribe('battery.chargeComplete', ({ payload } = {}) => {
  if (payload?.roverId) send('cue', String(payload.roverId));
});

function speakToRover(roverId, payload, options) {
  if (!worker) throw new Error('Rover audio worker unavailable');
  send('tts', roverId, payload, options);
}

// Server announcements stay off private rovers, which may be in someone's room.
function speakToPublicRovers(text) {
  for (const record of rovers.values()) {
    if (record.private?.enabled || !record.meta?.media?.audioPlayback?.enabled) continue;
    try {
      speakToRover(String(record.id), { text });
    } catch (error) {
      logger.warn('Failed to announce on rover', { roverId: record.id, error: error.message });
    }
  }
}

start();

module.exports = { send, request, events, speakToRover, speakToPublicRovers };
