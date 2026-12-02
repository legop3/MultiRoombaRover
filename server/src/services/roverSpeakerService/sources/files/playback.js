const { spawn } = require('child_process');
const { createPcmLimiter } = require('../../../../helpers/pcmLimiter');
const { attach, FRAME_BYTES, registerSourceChannel } = require('../../playback');
const { parentPort } = require('node:worker_threads');
const logger = require('../../../../globals/logger').child('roverFilePlaybackService');
const mixerChannel = registerSourceChannel({ id: 'files', label: 'Audio files', defaultGainDb: 0 });
const inputs = new Map();

function stop(input) {
  if (!input || inputs.get(input.id) !== input) return;
  inputs.delete(input.id);
  input.detach?.();
  input.process?.kill();
  parentPort.postMessage({ event: 'inputClosed', kind: 'files', id: input.id, token: input.token });
}

function play(id, token, format, bytes) {
  const upload = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (inputs.has(id)) stop(inputs.get(id));
  const input = { id, token };
  inputs.set(id, input);
  const limitPcm = createPcmLimiter();
  try {
    input.detach = attach(id, {
      channel: mixerChannel,
      readFrame() {
        const frame = input.process.stdout.read(FRAME_BYTES);
        if (!frame && input.process.stdout.readableEnded) stop(input);
        return frame && limitPcm(frame);
      },
      close() { stop(input); },
    });
    const child = spawn('ffmpeg', [
      '-hide_banner', '-loglevel', 'warning', '-protocol_whitelist', 'pipe', '-f', format, '-i', 'pipe:0',
      '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', '-flush_packets', '1', '-f', 's16le', 'pipe:1',
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    input.process = child;
    const warn = error => logger.warn('Audio file decoder', { roverId: id, error: String(error).trim() });
    child.stderr.on('data', warn);
    child.stdin.on('error', warn);
    child.on('error', warn);
    child.once('close', code => { if (code !== 0) stop(input); });
    child.stdin.end(upload);
  } catch (error) {
    stop(input);
    throw error;
  }
}

module.exports = {
  play,
  stop(id, token) {
    const input = inputs.get(id);
    if (input?.token === token) stop(input);
  },
};
