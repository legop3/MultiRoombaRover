// Server TTS service
// Purpose: Owns provider registration, capability metadata, and audio transport.
// Scope: Providers only synthesize; this service decides how their streams are used.
const { spawn } = require('child_process');
const { PassThrough } = require('stream');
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
      let frame;
      if (speech) {
        const output = speech.output;
        // Build a small lead before playback so decoder bursts do not become
        // gaps within a word. Short utterances can start once decoding exits.
        if (speech.started || speech.finished || output.readableLength >= FRAME_BYTES * 8) {
          frame = output.read(FRAME_BYTES);
          if (frame) {
            if (!speech.started) speech.firstAudioMs = Math.round(now - speech.requestedAt);
            speech.started = true;
            speech.bytes += frame.length;
          }
          if (output.readableEnded) {
            logger.info('TTS speech forwarded', {
              roverId, provider: speech.provider, firstAudioMs: speech.firstAudioMs,
              audioMs: Math.round(speech.bytes / 32), decoderExit: speech.exitCode,
            });
            worker.speech = null;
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

function createSpeechStream(payload, targetId) {
  const provider = getProvider(payload.engine);
  const source = provider.createStream(payload);
  const decoder = spawn('ffmpeg', [
    '-nostdin', '-hide_banner', '-loglevel', 'warning', '-f', 'wav',
    '-ignore_length', '1', '-probesize', '32', '-analyzeduration', '1', '-i', 'pipe:0',
    '-ac', '1', '-ar', '16000', '-flush_packets', '1', '-f', 's16le', 'pipe:1',
  ], { stdio: ['pipe', 'pipe', 'pipe'] });
  monitor(source, targetId, provider.id);
  monitor(decoder, targetId, 'speech decoder');
  // Node resumes child stdout on exit. Keep the paced reader on a separate
  // stream so the remaining samples cannot be discarded as the decoder exits.
  const output = new PassThrough({ highWaterMark: 8192 });
  decoder.stdout.pipe(output);
  const speech = { source, decoder, output, provider: provider.id, requestedAt: performance.now(), bytes: 0 };
  source.stdout.pipe(decoder.stdin);
  decoder.on('exit', (code) => {
    speech.finished = true;
    speech.exitCode = code;
    if (source.exitCode === null) source.kill();
  });
  output.on('close', () => {
    source.kill();
    decoder.kill();
  });
  speech.stop = () => output.destroy();
  return speech;
}

function streamToRover(roverId, payload) {
  const worker = ensurePublisher(roverId);
  if (!worker) throw new Error('Rover TTS stream unavailable');
  stopSpeech(worker);
  worker.speech = createSpeechStream(payload, roverId);
}

function speakToRover(roverId, rawPayload) {
  const payload = { ...rawPayload, engine: getProvider(rawPayload.engine).id };
  streamToRover(roverId, payload);
  issueCommand(roverId, { type: 'tts', tts: { ...payload, serverGenerated: true, speak: true } });
}

module.exports = { getCapabilities, speakToRover, createSpeechStream };
