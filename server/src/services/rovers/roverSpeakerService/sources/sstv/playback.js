const { Readable } = require('node:stream');
const { parentPort } = require('node:worker_threads');
const { SstvEncoder, SstvMode } = require('rasterwave-node');
const { attach, FRAME_BYTES, SAMPLE_RATE, registerSourceChannel } = require('../../playback');
const logger = require('../../../../../globals/logger').child('roverSstv');

const mixerChannel = registerSourceChannel({ id: 'sstv', label: 'SSTV', defaultGainDb: 0 });
const inputs = new Map();
// A steady tone sounds much louder than speech at the same peak. Match the horn.
const AMPLITUDE = 0.25;
const CHUNK_SAMPLES = SAMPLE_RATE / 10;

async function* encode(pixels) {
  const encoder = new SstvEncoder(pixels, SstvMode.Robot36, SAMPLE_RATE, { amplitude: AMPLITUDE });
  try {
    while (!encoder.isFinished) {
      const samples = await encoder.readSamples(CHUNK_SAMPLES);
      const pcm = Buffer.allocUnsafe(samples.length * 2);
      for (let i = 0; i < samples.length; i++) pcm.writeInt16LE(Math.round(samples[i] * 32767), i * 2);
      if (pcm.length) yield pcm;
    }
  } finally {
    await encoder.dispose();
  }
}

function stop(input) {
  if (!input || inputs.get(input.id) !== input) return;
  inputs.delete(input.id);
  input.detach?.();
  input.output.destroy();
  parentPort.postMessage({ event: 'inputClosed', kind: 'sstv', id: input.id, token: input.token });
}

function play(id, token, pixels) {
  stop(inputs.get(id));
  // Encode about a second ahead. An underrun would shift every later scan line.
  const output = Readable.from(encode(pixels), { objectMode: false, highWaterMark: SAMPLE_RATE * 2 });
  const input = { id, token, output };
  inputs.set(id, input);
  output.on('error', error => {
    logger.warn('SSTV encoding failed', { roverId: id, error: error.message });
    stop(input);
  });
  try {
    input.detach = attach(id, {
      channel: mixerChannel,
      readFrame() {
        const frame = output.read(FRAME_BYTES);
        if (!frame && output.readableEnded) stop(input);
        return frame;
      },
      close() { stop(input); },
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
