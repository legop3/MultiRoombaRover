const PCM_PEAK = 32767;

function createPcmLimiter({ gainDb = 0, levelDb = -22, peakDb = -3, sampleRate = 16000, levelWindow = 0.06 } = {}) {
  const gain = 10 ** (gainDb / 20);
  const peakLimit = Math.floor(PCM_PEAK * 10 ** (peakDb / 20));
  const levelLimitSquared = (PCM_PEAK * 10 ** (levelDb / 20)) ** 2;
  const levelWeight = 1 - Math.exp(-1 / (sampleRate * levelWindow));
  const releaseWeight = 1 - Math.exp(-1 / (sampleRate * 0.12));
  let levelSquared = 0;
  let attenuation = 1;

  return function limitPcm(buffer) {
    // Track recent power and the current sample without buffering input.
    for (let offset = 0; offset + 1 < buffer.length; offset += 2) {
      const sample = buffer.readInt16LE(offset) * gain;
      const magnitude = Math.abs(sample);
      levelSquared += (sample * sample - levelSquared) * levelWeight;
      const levelGain = levelSquared > levelLimitSquared ? Math.sqrt(levelLimitSquared / levelSquared) : 1;
      const peakGain = magnitude > peakLimit ? peakLimit / magnitude : 1;
      attenuation = Math.min(levelGain, peakGain, attenuation + (1 - attenuation) * releaseWeight);
      buffer.writeInt16LE(Math.round(sample * attenuation), offset);
    }
    return buffer;
  };
}

function createMixPeakLimiter(frameMs) {
  const ceiling = Math.floor(PCM_PEAK * 10 ** (-3 / 20));
  const release = 1 - Math.exp(-frameMs / 120);
  let gain = 1;

  return function limitMix(samples, peak = 1) {
    // The mixer already has a complete frame. Reduce gain immediately, then
    // recover across subsequent frames so overlap doesn't cause fast pumping.
    gain = Math.min(ceiling / peak, gain + (1 - gain) * release);
    if (!samples) return null;
    const frame = Buffer.allocUnsafe(samples.length * 2);
    for (let i = 0; i < samples.length; i++) frame.writeInt16LE(Math.round(samples[i] * gain), i * 2);
    return frame;
  };
}

module.exports = { createPcmLimiter, createMixPeakLimiter };
