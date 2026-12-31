const { attach, FRAME_BYTES, SAMPLE_RATE, registerSourceChannel } = require('../playback');

const mixerChannel = registerSourceChannel({ id: 'horn', label: 'Horn', defaultGainDb: 0 });

const horns = new Map();
const RATE = SAMPLE_RATE;
const MAX_SAMPLES = RATE * 10;
const ATTACK_SAMPLES = RATE * 0.02;
const RELEASE_SAMPLES = RATE * 0.06;

function handleHorn(roverId, payload = {}) {
  const action = String(payload.action || '').trim().toLowerCase();
  if (['stop', 'off'].includes(action)) {
    horns.get(roverId)?.stop();
    return;
  }
  if (!['start', 'on', 'honk'].includes(action)) throw new Error('Invalid horn action');
  const freqs = (Array.isArray(payload.freqs) ? payload.freqs : [])
    .filter(freq => Number.isFinite(freq) && freq > 0 && freq < RATE / 2).slice(0, 4);
  if (!freqs.length) {
    horns.get(roverId)?.stop();
    return;
  }
  if (horns.has(roverId)) return;
  const sine = String(payload.waveform).trim().toLowerCase() === 'sine';
  const amplitude = 32767 * 0.25 * (sine ? 1 : 0.7) / freqs.length;
  let position = 0;
  let releaseAt = MAX_SAMPLES;
  const stop = () => { releaseAt = Math.min(releaseAt, position); };
  const detach = attach(roverId, {
    channel: mixerChannel,
    readFrame() {
      if (position >= releaseAt + RELEASE_SAMPLES) {
        detach();
        return null;
      }
      const frame = Buffer.allocUnsafe(FRAME_BYTES);
      for (let i = 0; i < FRAME_BYTES / 2; i++, position++) {
        let sum = 0;
        for (const freq of freqs) {
          const phase = (position * freq / RATE) % 1;
          sum += sine ? Math.sin(phase * 2 * Math.PI) : 2 * phase - 1;
        }
        const envelope = Math.max(0, Math.min(1, position / ATTACK_SAMPLES,
          (releaseAt + RELEASE_SAMPLES - position) / RELEASE_SAMPLES));
        frame.writeInt16LE(Math.round(amplitude * envelope * sum), i * 2);
      }
      return frame;
    },
    close() { horns.delete(roverId); },
  });
  horns.set(roverId, { stop });
}

module.exports = { handleHorn };
