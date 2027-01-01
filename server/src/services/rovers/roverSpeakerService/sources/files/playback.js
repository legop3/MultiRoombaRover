const { spawn } = require('child_process');
const { PassThrough } = require('node:stream');
const { attach, FRAME_BYTES, SAMPLE_RATE, registerSourceChannel } = require('../../playback');
const { parentPort } = require('node:worker_threads');
const logger = require('../../../../../globals/logger').child('roverFilePlaybackService');
const mixerChannel = registerSourceChannel({ id: 'files', label: 'Audio files', defaultGainDb: 0 });
const inputs = new Map();

function stop(input) {
  if (!input || inputs.get(input.id) !== input) return;
  inputs.delete(input.id);
  input.detach?.();
  input.output?.destroy();
  input.process?.kill();
  parentPort.postMessage({ event: 'inputClosed', kind: 'files', id: input.id, token: input.token });
}

function play(id, token, format, bytes) {
  const upload = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (inputs.has(id)) stop(inputs.get(id));
  const input = { id, token };
  inputs.set(id, input);
  const formatFilter = `aformat=sample_rates=${SAMPLE_RATE}:channel_layouts=mono`;
  const inputArgs = ['-nostdin', '-hide_banner', '-protocol_whitelist', 'pipe', '-f', format, '-i', 'pipe:0', '-map', '0:a:0', '-vn'];

  function startDecoder(args, stdout, onClose) {
    const child = spawn('ffmpeg', [...inputArgs, ...args], { stdio: ['pipe', stdout, 'pipe'] });
    input.process = child;
    let diagnostics = '';
    child.stderr.on('data', chunk => { diagnostics = (diagnostics + chunk).slice(-8192); });
    child.stdin.on('error', () => {}); // The exit handler reports decoder failures.
    child.once('error', error => { diagnostics += error.message; });
    child.once('close', code => {
      if (inputs.get(id) === input) onClose(code, diagnostics);
    });
    child.stdin.end(upload);
    return child;
  }

  function fail(reason, diagnostics) {
    logger.warn(reason, { roverId: id, error: diagnostics.trim() });
    parentPort.postMessage({ event: 'fileError', id, token, reason });
    stop(input);
  }

  try {
    input.detach = attach(id, {
      channel: mixerChannel,
      readFrame() {
        const output = input.output;
        if (!output) return null;
        const frame = output.read(FRAME_BYTES);
        if (!frame && output.readableEnded) stop(input);
        return frame;
      },
      close() { stop(input); },
    });
    startDecoder(['-nostats', '-af', `${formatFilter},ebur128=peak=true:framelog=verbose`, '-f', 'null', '-'],
      'ignore', (code, diagnostics) => {
        // Measure the exact mono feed. One attenuation for the entire file preserves dynamics.
        const loudness = Number(diagnostics.match(/Integrated loudness:\s+I:\s+(-?[\d.]+) LUFS/)?.[1]);
        const peak = Number(diagnostics.match(/True peak:\s+Peak:\s+(-?(?:[\d.]+|inf)) dBFS/)?.[1]?.replace('inf', 'Infinity'));
        if (code !== 0 || !Number.isFinite(loudness) || Number.isNaN(peak)) {
          fail('Could not analyze audio file', diagnostics);
          return;
        }
        const gainDb = Math.min(0, -23 - loudness, -3 - peak);
        const decoder = startDecoder(['-loglevel', 'warning', '-af', `${formatFilter},volume=${gainDb}dB`,
          '-c:a', 'pcm_s16le', '-flush_packets', '1', '-f', 's16le', 'pipe:1'], 'pipe',
          (exitCode, error) => { if (exitCode !== 0) fail('Could not play audio file', error); });
        // A child exit resumes its stdout. Keep decoded audio in a separate
        // stream so the mixer can drain the last samples at playback pace.
        input.output = new PassThrough({ highWaterMark: FRAME_BYTES * 10 });
        decoder.stdout.pipe(input.output);
        parentPort.postMessage({ event: 'fileReady', id, token });
      });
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
