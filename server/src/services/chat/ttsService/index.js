// Server TTS service
// Purpose: Owns provider registration, capability metadata, and shared PCM synthesis.
// Scope: Providers only synthesize; this service decides how their streams are used.
const { createPcmDecoder } = require('./pcm');
const logger = require('../../../globals/logger').child('ttsService');
const providerDefinitions = [
  require('./providers/chromegtts'),
  require('./providers/espeak'),
  require('./providers/flite'),
  require('./providers/dectalk'),
  require('./providers/piper'),
  require('./providers/rhvoice'),
  require('./providers/pockettts'),
  require('./providers/pico'),
  require('./providers/gnuspeech'),
  require('./providers/rsynth'),
  require('./providers/mbrola'),
  require('./providers/coqui'),
  require('./providers/ivona'),
  // One shared install exports a provider per retro engine.
  ...require('./providers/retropack'),
];
const providers = new Map(providerDefinitions.map((provider) => [provider.id, provider]));

function monitor(proc, roverId, stage) {
  const report = (message) => logger.warn('TTS process error', { roverId, stage, message });
  proc.on('error', (err) => report(err.message));
  proc.stdin?.on('error', (err) => report(err.message));
  proc.stderr.on('data', (data) => report(String(data).trim()));
  proc.on('close', (code) => {
    if (code) report(`Exited with code ${code}`);
  });
}

function getProvider(engine) {
  const value = String(engine || '').toLowerCase();
  return providerDefinitions.find((provider) => provider.aliases.includes(value)) || providers.get('piper');
}

function getCapabilities() {
  return providerDefinitions.map(({ id, label, options }) => ({ id, label, options }));
}

function createSpeechStream(payload, targetId, workerTarget = targetId, outputRate) {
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
  }, recordFailure, gainDb, outputRate);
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

function warmProviders(target) {
  for (const provider of providerDefinitions) {
    provider.warm?.(target);
  }
}

function disposeProviders(target) {
  for (const provider of providerDefinitions) provider.dispose?.(target);
}

module.exports = { getCapabilities, getProvider, createSpeechStream, warmProviders, disposeProviders };
