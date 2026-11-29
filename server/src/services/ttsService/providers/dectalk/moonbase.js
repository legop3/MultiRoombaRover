// WebSpeak "Moonbase Alpha" preset: synthesis at 11025 Hz, then 4x zero-order-
// hold upsampling (every int16 sample repeated 4x, length (n-1)*4+1, last
// sample copied) emitted as PCM16 mono 44100 WAV. Reproduces WebSpeak's
// improveTheAudio(); this repo then resamples to 16 kHz for the rover.
const fs = require('fs');

const FACTOR = 4;
const RATE = 44100;

function dataChunk(wav) {
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'data') return wav.subarray(offset + 8, offset + 8 + size);
    offset += 8 + size + (size & 1);
  }
  return wav.subarray(0);
}

function header(byteLength) {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + byteLength, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(byteLength, 40);
  return h;
}

const input = dataChunk(fs.readFileSync(process.argv[2]));
const samples = Math.floor(input.length / 2);
const outSamples = samples === 0 ? 0 : (samples - 1) * FACTOR + 1;
const pcm = Buffer.alloc(outSamples * 2);

let out = 0;
for (let i = 0; i < samples; i++) {
  const value = input.readInt16LE(i * 2);
  const repeats = i === samples - 1 ? 1 : FACTOR;
  for (let j = 0; j < repeats; j++) {
    pcm.writeInt16LE(value, out);
    out += 2;
  }
}

process.stdout.write(Buffer.concat([header(pcm.length), pcm]));
