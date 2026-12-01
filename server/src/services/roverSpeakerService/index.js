const { spawn } = require('child_process');
const { getSourceGain, registerSourceChannel } = require('./sourceMixer');
const { wavHeader } = require('../ttsService/pcmWorker');
const { rovers, managerEvents } = require('../roverManager');
const logger = require('../../globals/logger').child('roverSpeakerService');

const FRAME_BYTES = 320;
const silence = Buffer.alloc(FRAME_BYTES);
const sessions = new Map();

function start(session) {
  const { roverId, url, sources } = session;
  const publisher = spawn('ffmpeg', [
    '-nostdin', '-hide_banner', '-loglevel', 'warning',
    // The raw PCM demuxer batches 64 ms at this rate. A streaming WAV header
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
  publisher.stdin.write(wavHeader(16000));
  let nextFrameAt = performance.now();
  let blockedAt;
  const timer = setInterval(() => {
    const now = performance.now();
    if (publisher.stdin.writableNeedDrain) {
      blockedAt ??= now;
      if (now - blockedAt > 1000) {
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
      let peak = 1;
      for (const source of sources) {
        try {
          const frame = source.readFrame(now);
          const gain = getSourceGain(source.channel);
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
      let frame = silence;
      if (sum) {
        for (const sample of sum) peak = Math.max(peak, Math.abs(sample));
        const gain = Math.min(1, 32767 / peak);
        frame = Buffer.allocUnsafe(FRAME_BYTES);
        for (let i = 0; i < sum.length; i++) frame.writeInt16LE(Math.round(sum[i] * gain), i * 2);
      }
      publisher.stdin.write(frame);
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

function ensure(roverId) {
  const media = rovers.get(roverId)?.meta?.media?.audioPlayback;
  if (!media?.enabled || !media.streamUrl) {
    stop(roverId);
    return null;
  }
  const url = `rtsp://127.0.0.1:8554${new URL(media.streamUrl).pathname}`;
  let session = sessions.get(roverId);
  if (session?.url === url) return session;
  stop(roverId);
  session = { roverId, url, sources: new Set() };
  sessions.set(roverId, session);
  start(session);
  return session;
}

function attach(roverId, source) {
  const session = ensure(roverId);
  if (!session) throw new Error('Rover speaker unavailable');
  session.sources.add(source);
  return () => detach(session, source);
}

managerEvents.on('rover', ({ roverId, action }) => {
  if (action === 'removed') stop(roverId);
  if (action === 'upsert') {
    try { ensure(roverId); }
    catch (error) { logger.warn('Speaker setup failed', { roverId, error: error.message }); }
  }
});

module.exports = { attach, FRAME_BYTES, registerSourceChannel };
