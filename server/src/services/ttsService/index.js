// Server TTS service
// Purpose: Owns provider registration, capability metadata, and audio transport.
// Scope: Providers only synthesize; this service decides how their streams are used.
const { spawn } = require('child_process');
const { createPcmDecoder } = require('./pcm');
const { wavHeader } = require('./pcmWorker');
const logger = require('../../globals/logger').child('ttsService');
const roverManager = require('../roverManager');
const { managerEvents } = roverManager;
const { issueCommand } = require('../commandService');
const providerDefinitions = [
  require('./providers/chromegtts'),
  require('./providers/espeak'),
  require('./providers/flite'),
  require('./providers/opentv'),
  require('./providers/opensapi4'),
  require('./providers/dectalk'),
  require('./providers/piper'),
  require('./providers/rhvoice'),
  require('./providers/pockettts'),
  require('./providers/sam'),
  require('./providers/outspoken'),
];
const providers = new Map(providerDefinitions.map((provider) => [provider.id, provider]));
const active = new Map();

const FRAME_BYTES = 320; // 10 ms of signed 16-bit mono PCM at 16 kHz.
const SPEECH_LEAD_BYTES = FRAME_BYTES * 4;
const silence = Buffer.alloc(FRAME_BYTES);

function monitor(proc, roverId, stage) {
  const report = (message) => logger.warn('TTS process error', { roverId, stage, message });
  proc.on('error', (err) => report(err.message));
  proc.stdin?.on('error', (err) => report(err.message));
  proc.stderr.on('data', (data) => report(String(data).trim()));
  proc.on('close', (code) => {
    if (code) report(`Exited with code ${code}`);
  });
}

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

function ensurePublisher(roverId) {
  const media = roverManager.rovers.get(roverId)?.meta?.media?.tts;
  if (!media?.enabled || !media.streamUrl) return null;
  if (active.has(roverId)) return active.get(roverId);
  // MediaMTX runs beside Node. The advertised address belongs to the rover reader.
  const url = `rtsp://127.0.0.1:8554${new URL(media.streamUrl).pathname}`;
  const publisher = spawn('ffmpeg', [
    '-nostdin', '-hide_banner', '-loglevel', 'warning',
    // The raw PCM demuxer batches 64 ms at this rate. A streaming WAV header
    // lets the WAV demuxer read one Opus frame at a time.
    '-f', 'wav', '-ignore_length', '1', '-max_size', String(FRAME_BYTES),
    '-probesize', '32', '-analyzeduration', '1',
    '-i', 'pipe:0', '-c:a', 'libopus', '-b:a', '24000', '-application', 'lowdelay',
    '-frame_duration', '10', '-compression_level', '0', '-flush_packets', '1',
    '-muxdelay', '0', '-f', 'rtsp', '-rtsp_transport', 'tcp', url,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });
  monitor(publisher, roverId, 'RTSP publisher');
  publisher.stdin.write(wavHeader(16000));
  const worker = { publisher, speech: null, queue: [] };
  active.set(roverId, worker);
  // Catch up after late callbacks. Cap catch-up so a long stall cannot queue
  // seconds of audio into the RTSP publisher.
  let nextFrameAt = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    nextFrameAt = Math.max(nextFrameAt, now - 90);
    while (nextFrameAt <= now && !publisher.stdin.destroyed && !publisher.stdin.writableNeedDrain) {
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
      if (frame && frame.length < FRAME_BYTES) frame = Buffer.concat([frame, silence], FRAME_BYTES);
      publisher.stdin.write(frame || silence);
      nextFrameAt += 10;
    }
  }, 10);
  publisher.on('close', () => {
    clearInterval(timer);
    stopSpeech(worker, roverId, 'publisher-closed');
    if (active.get(roverId) !== worker) return;
    active.delete(roverId);
    setTimeout(() => {
      try { ensurePublisher(roverId); }
      catch (err) { logger.warn('TTS publisher setup failed', { roverId, error: err.message }); }
    }, 1000).unref();
  });
  return worker;
}

managerEvents.on('rover', ({ roverId, action }) => {
  if (action === 'upsert') {
    try {
      if (ensurePublisher(roverId)) warmProviders(roverId);
      else disposeProviders(roverId);
    } catch (err) { logger.warn('TTS publisher setup failed', { roverId, error: err.message }); }
  }
  if (action === 'removed') {
    disposeProviders(roverId);
    const worker = active.get(roverId);
    active.delete(roverId);
    worker?.publisher.kill();
  }
});

function getProvider(engine) {
  const value = String(engine || '').toLowerCase();
  return providerDefinitions.find((provider) => provider.aliases.includes(value)) || providers.get('piper');
}

function getCapabilities() {
  return providerDefinitions.map(({ id, label, options }) => ({ id, label, options }));
}

function createSpeechStream(payload, targetId, workerTarget = targetId) {
  const requestedAt = performance.now();
  const provider = getProvider(payload.engine);
  const source = provider.createStream?.(payload);
  const input = source?.stdout ?? provider.openAudio(payload, workerTarget);
  if (source) monitor(source, targetId, provider.id);
  // Keep decoded PCM on a separate stream. Child stdout can resume
  // automatically when the provider exits, even during paced playback.
  const voiceGains = provider.voiceCalibrationGainDb;
  const voice = payload.options?.voice;
  const gainDb = voiceGains && Object.hasOwn(voiceGains, voice)
    ? voiceGains[voice]
    : provider.calibrationGainDb;
  const output = createPcmDecoder(() => {
    speech.decoderFirstMs ??= Math.round(performance.now() - requestedAt);
  }, recordFailure, gainDb);
  const speech = { output, provider: provider.id, requestedAt, bytes: 0 };

  function recordFailure(error) {
    speech.error ??= error.message;
    logger.warn('TTS synthesis or decode failed', { targetId, provider: provider.id, error: error.message });
  }

  function endInput(error) {
    if (output.destroyed || output.writableEnded) return;
    if (error) recordFailure(error);
    // Finish decoding data already written to the transform and leave its
    // readable buffer intact so the playback queue can drain it in order.
    input.unpipe(output);
    output.end();
  }

  input.once('data', () => { speech.providerFirstMs = Math.round(performance.now() - requestedAt); });
  input.on('error', endInput);
  if (source) {
    source.once('error', endInput);
    // Child close follows stdout EOF and carries the synthesis exit status.
    source.once('close', (code, signal) => {
      endInput(code === 0 ? undefined : new Error(`Provider exited (${signal || code})`));
    });
  } else {
    input.once('end', () => endInput());
    input.once('close', () => {
      if (!input.readableEnded) endInput(new Error('Provider stream closed before EOF'));
    });
  }
  output.on('error', (error) => {
    recordFailure(error);
    speech.finished = true;
  });
  output.on('finish', () => { speech.finished = true; });
  output.on('close', () => {
    input.destroy();
    source?.kill();
  });
  input.pipe(output, { end: false });
  speech.stop = () => output.destroy();
  return speech;
}

function startNextSpeech(roverId, worker) {
  const { payload, socketId } = worker.queue.shift();
  try {
    worker.speech = createSpeechStream(payload, roverId);
    worker.speech.socketId = socketId;
    issueCommand(roverId, { type: 'tts', tts: { ...payload, serverGenerated: true, speak: true } });
  } catch (err) {
    stopSpeech(worker, roverId, 'start-failed');
    logger.warn('Rover speech could not start', { roverId, error: err.message });
  }
}

function speakToRover(roverId, rawPayload, { socketId = null, interruptOwn = true } = {}) {
  const worker = ensurePublisher(roverId);
  if (!worker) throw new Error('Rover TTS stream unavailable');
  if (worker.queue.length >= 32) throw new Error('Rover TTS queue is full');
  const { text, engine, options } = rawPayload;
  worker.queue.push({ payload: { text, engine: getProvider(engine).id, options }, socketId });
  // Replacing active speech never changes the position of queued messages.
  if (socketId && interruptOwn && worker.speech?.socketId === socketId) {
    stopSpeech(worker, roverId, 'sender-interrupted');
  }
}

function warmProviders(target) {
  for (const provider of providerDefinitions) {
    provider.warm?.(target);
  }
}

function disposeProviders(target) {
  for (const provider of providerDefinitions) provider.dispose?.(target);
}

module.exports = { getCapabilities, speakToRover, createSpeechStream, warmProviders, disposeProviders };
