const { spawn } = require('child_process');
const { createMixPeakLimiter } = require('../../../helpers/pcmLimiter');
const { registerSourceChannel } = require('./sourceMixer');
const { wavHeader } = require('../../chat/ttsService/pcmWorker');
const logger = require('../../../globals/logger').child('roverSpeakerService');

const SAMPLE_RATE = 48000;
const FRAME_BYTES = SAMPLE_RATE / 100 * 2;
const silence = Buffer.alloc(FRAME_BYTES);
const sessions = new Map();
let gains = {};

function start(session) {
  const { roverId, url, sources } = session;
  const publisher = spawn('ffmpeg', [
    '-nostdin', '-hide_banner', '-loglevel', 'warning',
    // The raw PCM demuxer batches multiple frames. A streaming WAV header
    // lets the WAV demuxer read one Opus frame at a time.
    '-f', 'wav', '-ignore_length', '1', '-max_size', String(FRAME_BYTES),
    '-probesize', '32', '-analyzeduration', '1',
    '-i', 'pipe:0', '-c:a', 'libopus', '-b:a', '64000', '-application', 'lowdelay',
    '-frame_duration', '10', '-compression_level', '0', '-flush_packets', '1',
    '-muxdelay', '0', '-f', 'rtsp', '-rtsp_transport', 'tcp', url,
  ], { stdio: ['pipe', 'ignore', 'pipe'] });
  session.publisher = publisher;
  const warn = (error) => logger.warn('Speaker publisher', { roverId, error: String(error).trim() });
  publisher.on('error', warn);
  publisher.stdin.on('error', warn);
  publisher.stderr.on('data', warn);
  publisher.stdin.write(wavHeader(SAMPLE_RATE));
  let nextFrameAt = performance.now();
  const startupDeadline = nextFrameAt + 8000;
  let blockedAt;
  const limitMix = createMixPeakLimiter(10);
  const timer = setInterval(() => {
    const now = performance.now();
    if (publisher.stdin.writableNeedDrain) {
      blockedAt ??= now;
      // FFmpeg can be blocked opening RTSP while the server handles auth.
      if (now >= startupDeadline && now - blockedAt > 1000) {
        warn('publisher input stalled');
        clearInterval(timer);
        publisher.kill('SIGKILL');
      }
      return;
    }
    blockedAt = undefined;
    nextFrameAt = Math.max(nextFrameAt, now - 90);
    while (nextFrameAt <= now && !publisher.stdin.destroyed && !publisher.stdin.writableNeedDrain) {
      let sum;
      for (const source of sources) {
        try {
          const frame = source.readFrame(now);
          const gain = gains[source.channel] ?? 1;
          // Keep consuming muted sources so playback order and live timing stay intact.
          if (!frame?.length || gain === 0) continue;
          sum ??= new Float64Array(FRAME_BYTES / 2);
          for (let i = 0; i < Math.min(FRAME_BYTES, frame.length) / 2; i++) {
            sum[i] += frame.readInt16LE(i * 2) * gain;
          }
        } catch (error) {
          warn(error);
          detach(session, source);
        }
      }
      let peak = 1;
      if (sum) for (const sample of sum) peak = Math.max(peak, Math.abs(sample));
      publisher.stdin.write(limitMix(sum, peak) ?? silence);
      nextFrameAt += 10;
    }
  }, 10);
  session.timer = timer;
  publisher.once('close', () => {
    clearInterval(timer);
    if (sessions.get(roverId) !== session) return;
    session.retry = setTimeout(() => start(session), 1000);
    session.retry.unref();
  });
}

function detach(session, source) {
  if (!session.sources.delete(source)) return;
  try { source.close?.(); }
  catch (error) { logger.warn('Speaker source cleanup failed', { roverId: session.roverId, error: error.message }); }
}

function stop(roverId) {
  const session = sessions.get(roverId);
  if (!session) return;
  sessions.delete(roverId);
  clearTimeout(session.retry);
  clearInterval(session.timer);
  session.publisher.kill();
  for (const source of session.sources) detach(session, source);
}

function ensure(roverId, url) {
  let session = sessions.get(roverId);
  if (session?.url === url) return session;
  stop(roverId);
  session = { roverId, url, sources: new Set() };
  sessions.set(roverId, session);
  start(session);
  return session;
}

function attach(roverId, source) {
  const session = sessions.get(roverId);
  if (!session) throw new Error('Rover speaker unavailable');
  session.sources.add(source);
  return () => detach(session, source);
}

module.exports = {
  attach, FRAME_BYTES, SAMPLE_RATE, registerSourceChannel, ensure, stop,
  setGains(next) { gains = next; },
};
