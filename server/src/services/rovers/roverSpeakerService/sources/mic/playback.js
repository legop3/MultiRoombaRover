const { spawn } = require('child_process');
const { createPcmLimiter } = require('../../../../../helpers/pcmLimiter');
const { attach, FRAME_BYTES, SAMPLE_RATE, registerSourceChannel } = require('../../playback');
const { parentPort } = require('node:worker_threads');
const logger = require('../../../../../globals/logger').child('roverMicService');
const mixerChannel = registerSourceChannel({ id: 'mic', label: 'Rover mic', defaultGainDb: 0 });
const inputs = new Map();

function stop(input) {
  if (!input || inputs.get(input.id) !== input) return;
  inputs.delete(input.id);
  input.detach?.();
  input.process?.kill();
  parentPort.postMessage({ event: 'inputClosed', kind: 'mic', id: input.id, token: input.token });
}

function play(id, token, pathId) {
  stop(inputs.get(id));
  const input = { id, token, pathId };
  inputs.set(id, input);
  const url = `rtsp://127.0.0.1:8554/${encodeURIComponent(input.pathId)}`;
  let buffer = Buffer.alloc(0);
  const limitPcm = createPcmLimiter({ levelDb: -20, sampleRate: SAMPLE_RATE });
  input.detach = attach(input.id, {
    channel: mixerChannel,
    readFrame() {
      if (buffer.length < FRAME_BYTES) return null;
      const frame = buffer.subarray(0, FRAME_BYTES);
      buffer = buffer.subarray(FRAME_BYTES);
      return limitPcm(frame);
    },
    close() { stop(input); },
  });
  const child = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'warning', '-rtsp_transport', 'tcp', '-timeout', '5000000',
    '-probesize', '32', '-analyzeduration', '1', '-i', url, '-vn', '-ac', '1', '-ar', String(SAMPLE_RATE),
    '-c:a', 'pcm_s16le', '-flush_packets', '1', '-f', 's16le', 'pipe:1',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  input.process = child;
  const warn = error => logger.warn('Mic decoder', { roverId: input.id, error: String(error).trim() });
  child.on('error', warn);
  child.stderr.on('data', warn);
  child.stdout.on('data', chunk => {
    buffer = Buffer.concat([buffer, chunk]);
    const excess = buffer.length - FRAME_BYTES * 4;
    if (excess > 0) buffer = buffer.subarray(excess + (excess % 2));
  });
  child.once('close', () => stop(input));
}

module.exports = {
  play,
  stop(id, token) {
    const input = inputs.get(id);
    if (input?.token === token) stop(input);
  },
};
