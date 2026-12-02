const { attach, FRAME_BYTES, registerSourceChannel } = require('..');
const { getProvider, createSpeechStream, warmProviders, disposeProviders } = require('../../ttsService');
const roverManager = require('../../roverManager');
const logger = require('../../../globals/logger').child('roverTts');

const active = new Map();
const mixerChannel = registerSourceChannel({ id: 'tts', label: 'TTS', defaultGainDb: 0 });
const SPEECH_LEAD_BYTES = FRAME_BYTES * 4;

function finishSpeech(worker, roverId, outcome) {
  const speech = worker.speech;
  if (!speech) return;
  worker.speech = null;
  logger.info('TTS speech forwarded', {
    roverId, provider: speech.provider, socketId: speech.socketId, outcome, error: speech.error,
    providerFirstMs: speech.providerFirstMs, decoderFirstMs: speech.decoderFirstMs,
    firstAudioMs: speech.firstAudioMs, audioMs: Math.round(speech.bytes / 32),
  });
}

function stopSpeech(worker, roverId, outcome) {
  const speech = worker.speech;
  if (!speech) return;
  finishSpeech(worker, roverId, outcome);
  speech.stop();
}

function ensureSpeechSource(roverId) {
  if (active.has(roverId)) return active.get(roverId);
  const worker = { speech: null, queue: [] };
  attach(roverId, {
    channel: mixerChannel,
    readFrame(now) {
      if (!worker.speech && worker.queue.length) startNextSpeech(roverId, worker);
      const speech = worker.speech;
      let frame;
      if (speech) {
        const output = speech.output;
        // Build a small lead before playback so decoder bursts do not become
        // gaps within a word. Short utterances can start once decoding exits.
        if (speech.started || speech.finished || output.readableLength >= SPEECH_LEAD_BYTES) {
          frame = output.read(FRAME_BYTES);
          if (frame) {
            if (!speech.started) speech.firstAudioMs = Math.round(now - speech.requestedAt);
            speech.started = true;
            speech.bytes += frame.length;
          }
          if (output.readableEnded || output.destroyed) {
            finishSpeech(worker, roverId, speech.error ? 'failed' : 'completed');
          }
        }
      }
      return frame;
    },
    close() {
      active.delete(roverId);
      stopSpeech(worker, roverId, 'speaker-closed');
    },
  });
  active.set(roverId, worker);
  return worker;
}

roverManager.managerEvents.on('rover', ({ roverId, action }) => {
  if (action === 'upsert' && roverManager.rovers.get(roverId)?.meta?.media?.audioPlayback?.enabled) {
    warmProviders(roverId);
  }
  if (action === 'removed') disposeProviders(roverId);
});

function startNextSpeech(roverId, worker) {
  const { payload, socketId } = worker.queue.shift();
  try {
    worker.speech = createSpeechStream(payload, roverId);
    worker.speech.socketId = socketId;
    require('../../commandService').issueCommand(roverId, { type: 'tts', tts: { ...payload, serverGenerated: true, speak: true } });
  } catch (err) {
    stopSpeech(worker, roverId, 'start-failed');
    logger.warn('Rover speech could not start', { roverId, error: err.message });
  }
}

function speakToRover(roverId, rawPayload, { socketId = null, interruptOwn = true } = {}) {
  const worker = ensureSpeechSource(roverId);
  if (!worker) throw new Error('Rover TTS stream unavailable');
  if (worker.queue.length >= 32) throw new Error('Rover TTS queue is full');
  const { text, engine, options } = rawPayload;
  worker.queue.push({ payload: { text, engine: getProvider(engine).id, options }, socketId });
  // Replacing active speech never changes the position of queued messages.
  if (socketId && interruptOwn && worker.speech?.socketId === socketId) {
    stopSpeech(worker, roverId, 'sender-interrupted');
  }
}

module.exports = { speakToRover };
