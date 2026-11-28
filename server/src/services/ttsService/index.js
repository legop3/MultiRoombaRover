// Server TTS service
// Purpose: Owns provider registration, capability metadata, and audio transport.
// Scope: Providers only synthesize; this service decides how their streams are used.
const { spawn } = require('child_process');
const { pipeline } = require('stream/promises');
const logger = require('../../globals/logger').child('ttsService');
const roverManager = require('../roverManager');
const { managerEvents } = roverManager;
const { issueCommand } = require('../commandService');
const providerDefinitions = [require('./providers/chromegtts'), require('./providers/espeak'), require('./providers/flite')];
const providers = new Map(providerDefinitions.map((provider) => [provider.id, provider]));
const active = new Map();

const FRAME_BYTES = 320; // 10 ms of signed 16-bit mono PCM at 16 kHz.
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

function stopSpeech(worker) {
  const speech = worker.speech;
  worker.speech = null;
  if (!speech) return;
  speech.source.kill();
  speech.decoder.kill();
}

function ensurePublisher(roverId) {
  const media = roverManager.rovers.get(roverId)?.meta?.media?.tts;
  if (!media?.enabled || !media.streamUrl) return null;
  if (active.has(roverId)) return active.get(roverId);
  // MediaMTX runs beside Node. The advertised address belongs to the rover reader.
  const url = `rtsp://127.0.0.1:8554${new URL(media.streamUrl).pathname}`;
  const publisher = spawn('ffmpeg', [
    '-nostdin', '-hide_banner', '-loglevel', 'warning',
    '-f', 's16le', '-ar', '16000', '-ac', '1', '-probesize', '32', '-analyzeduration', '1',
    '-i', 'pipe:0', '-c:a', 'libopus', '-b:a', '24000', '-application', 'lowdelay',
    '-frame_duration', '10', '-compression_level', '0', '-flush_packets', '1',
    '-muxdelay', '0', '-f', 'rtsp', '-rtsp_transport', 'tcp', url,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });
  monitor(publisher, roverId, 'RTSP publisher');
  const worker = { publisher, speech: null };
  active.set(roverId, worker);
  // Catch up after late callbacks. Cap catch-up so a long stall cannot queue
  // seconds of audio into the RTSP publisher.
  let nextFrameAt = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    nextFrameAt = Math.max(nextFrameAt, now - 90);
    while (nextFrameAt <= now && !publisher.stdin.destroyed && !publisher.stdin.writableNeedDrain) {
      const speech = worker.speech;
      let frame = speech?.decoder.stdout.read(FRAME_BYTES);
      if (speech && speech.decoder.stdout.readableEnded) worker.speech = null;
      if (frame && frame.length < FRAME_BYTES) frame = Buffer.concat([frame, silence], FRAME_BYTES);
      publisher.stdin.write(frame || silence);
      nextFrameAt += 10;
    }
  }, 10);
  publisher.on('close', () => {
    clearInterval(timer);
    stopSpeech(worker);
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
    try { ensurePublisher(roverId); }
    catch (err) { logger.warn('TTS publisher setup failed', { roverId, error: err.message }); }
  }
  if (action === 'removed') {
    const worker = active.get(roverId);
    active.delete(roverId);
    worker?.publisher.kill();
  }
});

function getProvider(engine) {
  const value = String(engine || '').toLowerCase();
  return providerDefinitions.find((provider) => provider.aliases.includes(value)) || providers.get('chromegtts');
}

function getCapabilities() {
  return providerDefinitions.map(({ id, label, options }) => ({ id, label, options }));
}

function streamToRover(roverId, payload) {
  const worker = ensurePublisher(roverId);
  if (!worker) throw new Error('Rover TTS stream unavailable');
  stopSpeech(worker);
  const provider = getProvider(payload.engine);
  const source = provider.createStream(payload);
  const decoder = spawn('ffmpeg', [
    '-nostdin', '-hide_banner', '-loglevel', 'warning', '-f', 'wav',
    '-probesize', '32', '-analyzeduration', '1', '-i', 'pipe:0',
    '-ac', '1', '-ar', '16000', '-f', 's16le', 'pipe:1',
  ], { stdio: ['pipe', 'pipe', 'pipe'] });
  monitor(source, roverId, provider.id);
  monitor(decoder, roverId, 'speech decoder');
  worker.speech = { source, decoder };
  source.stdout.pipe(decoder.stdin);
  decoder.on('exit', () => {
    if (source.exitCode === null) source.kill();
  });
}

async function renderToFile(payload, filePath) {
  const source = getProvider(payload.engine).createStream(payload);
  // PTZ plays a regular WAV file, so finalize the size fields on disk.
  const muxer = spawn('ffmpeg', [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'wav', '-i', 'pipe:0', '-c:a', 'pcm_s16le', '-f', 'wav', filePath,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });
  function completion(proc) {
    return new Promise((resolve, reject) => {
      let error = '';
      proc.stderr.on('data', (data) => { error = (error + data).slice(-4000); });
      proc.on('error', reject);
      proc.on('close', (code) => code === 0 ? resolve() : reject(new Error(error.trim() || `TTS process exited ${code}`)));
    });
  }
  try {
    await Promise.all([completion(source), completion(muxer), pipeline(source.stdout, muxer.stdin)]);
  } finally {
    source.kill();
    muxer.kill();
  }
}

function speakToRover(roverId, rawPayload) {
  const payload = { ...rawPayload, engine: getProvider(rawPayload.engine).id };
  streamToRover(roverId, payload);
  issueCommand(roverId, { type: 'tts', tts: { ...payload, serverGenerated: true, speak: true } });
}

module.exports = { getCapabilities, speakToRover, renderToFile };
