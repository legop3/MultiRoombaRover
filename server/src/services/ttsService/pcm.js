const { Transform } = require('stream');

const OUTPUT_RATE = 16000;
const PEAK_LIMIT = Math.floor(32767 * 10 ** (-3 / 20));
const LEVEL_LIMIT_SQUARED = (32767 * 10 ** (-22 / 20)) ** 2;
const LEVEL_WEIGHT = 1 - Math.exp(-1 / (OUTPUT_RATE * 0.06));
const RELEASE_WEIGHT = 1 - Math.exp(-1 / (OUTPUT_RATE * 0.12));

// The built-in providers output mono PCM16 WAV. Consume the data chunk to
// EOF because synthesis pipes cannot update their declared WAV lengths.
function createPcmDecoder(onAudio, onTruncated = null, gainDb = 0) {
  const gain = 10 ** (gainDb / 20);
  let pending = Buffer.alloc(0);
  let remaining = 0;
  let state = 'riff';
  let sampleRate;
  let phase = 0;
  let sum = 0;
  let levelSquared = 0;
  let attenuation = 1;

  function emitAudio(callback, output) {
    // Follow recent signal power to tame sustained tones. Use the current
    // sample for peak protection so neither limit needs lookahead or buffering.
    for (let offset = 0; offset < output.length; offset += 2) {
      const sample = output.readInt16LE(offset) * gain;
      levelSquared += (sample * sample - levelSquared) * LEVEL_WEIGHT;
      const levelGain = levelSquared > LEVEL_LIMIT_SQUARED
        ? Math.sqrt(LEVEL_LIMIT_SQUARED / levelSquared) : 1;
      const peakGain = Math.abs(sample) > PEAK_LIMIT ? PEAK_LIMIT / Math.abs(sample) : 1;
      attenuation = Math.min(levelGain, peakGain, attenuation + (1 - attenuation) * RELEASE_WEIGHT);
      output.writeInt16LE(Math.round(sample * attenuation), offset);
    }
    if (output.length) onAudio();
    callback(null, output);
  }

  return new Transform({
    readableHighWaterMark: 8192,
    transform(chunk, _encoding, callback) {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      while (state !== 'samples') {
        if (state === 'riff') {
          if (pending.length < 12) return callback();
          if (pending.toString('ascii', 0, 4) !== 'RIFF' || pending.toString('ascii', 8, 12) !== 'WAVE') {
            return callback(new Error('TTS provider did not emit a WAV header'));
          }
          pending = pending.subarray(12);
          state = 'chunk';
        } else if (state === 'skip') {
          const count = Math.min(remaining, pending.length);
          pending = pending.subarray(count);
          remaining -= count;
          if (remaining) return callback();
          state = 'chunk';
        } else {
          if (pending.length < 8) return callback();
          const tag = pending.toString('ascii', 0, 4);
          const size = pending.readUInt32LE(4);
          if (tag === 'fmt ') {
            if (size < 16) return callback(new Error('Invalid TTS WAV format chunk'));
            if (pending.length < 24) return callback();
            sampleRate = pending.readUInt32LE(12);
            if (pending.readUInt16LE(8) !== 1 || pending.readUInt16LE(10) !== 1 ||
                pending.readUInt16LE(22) !== 16 || sampleRate < 8000 || sampleRate > 48000) {
              return callback(new Error('TTS WAV must use mono PCM16 at 8–48 kHz'));
            }
          }
          if (tag === 'data' && !sampleRate) return callback(new Error('TTS WAV format is missing'));
          pending = pending.subarray(8);
          remaining = size + (size % 2);
          state = tag === 'data' ? 'samples' : 'skip';
        }
      }

      const aligned = pending.length & ~1;
      const samples = pending.subarray(0, aligned);
      pending = pending.subarray(aligned);
      if (sampleRate === OUTPUT_RATE) return emitAudio(callback, Buffer.from(samples));

      // Average each output interval over the input samples it overlaps.
      // Preserve the fractional interval across arbitrary pipe chunk boundaries.
      const output = Buffer.allocUnsafe(2 * Math.ceil((aligned / 2) * OUTPUT_RATE / sampleRate));
      let offset = 0;
      for (let index = 0; index < aligned; index += 2) {
        const value = samples.readInt16LE(index);
        let width = OUTPUT_RATE;
        while (width) {
          const weight = Math.min(width, sampleRate - phase);
          width -= weight;
          sum += value * weight;
          phase += weight;
          if (phase === sampleRate) {
            output.writeInt16LE(Math.round(sum / sampleRate), offset);
            offset += 2;
            phase = 0;
            sum = 0;
          }
        }
      }
      emitAudio(callback, output.subarray(0, offset));
    },
    flush(callback) {
      if (state !== 'samples' || pending.length) {
        const error = new Error('Incomplete TTS WAV stream');
        // An odd trailing byte cannot form a sample, but earlier samples
        // remain playable. Report the truncation without destroying them.
        if (state !== 'samples' || !onTruncated) return callback(error);
        onTruncated(error);
      }
      callback();
    },
  });
}

module.exports = { createPcmDecoder };
