const { spawn } = require('child_process');
const { Readable } = require('stream');
const { wavHeader } = require('../../pcmWorker');

const binary = '/usr/local/lib/roverd/tts/sam/render';
const knobs = [['speed', 'Speed', 72], ['pitch', 'Pitch', 64], ['mouth', 'Mouth', 128], ['throat', 'Throat', 128]];

async function* render(text, options, signal) {
  // SAM renders each phrase in memory. Split on word boundaries where possible
  // to stay within the original reciter's fixed-size buffers.
  const chunks = text.normalize('NFKD').replace(/\p{Mark}/gu, '').replace(/[^\x20-\x7e]/g, ' ')
    .match(/\S.{0,63}(?=\s|$)|\S.{0,63}/g) || [];
  const args = knobs.map(([id, , fallback]) =>
    String(Math.min(255, Math.max(1, Math.round(options[id] ?? fallback)))));
  const mode = ['phonemes', 'sing'].includes(options.mode) ? options.mode : 'text';
  yield wavHeader(22050);
  for (const chunk of chunks) {
    signal.throwIfAborted();
    const child = spawn(binary, [...args, mode, chunk], { stdio: ['ignore', 'pipe', 'inherit'], signal, timeout: 3000 });
    const finished = new Promise((resolve) => {
      child.once('error', resolve);
      child.once('close', (code) => resolve(code === 0 ? null : new Error(`SAM exited (${code})`)));
    });
    try {
      yield* child.stdout;
      const error = await finished;
      if (error) throw error;
    } finally {
      child.kill();
    }
  }
}

module.exports = {
  id: 'sam', label: 'Software Automatic Mouth', aliases: ['sam'],
  calibrationGainDb: -10.9,
  options: [
    ...knobs.map(([id, label, defaultValue]) =>
      ({ id, label, type: 'number', min: 1, max: 255, step: 1, default: defaultValue })),
    { id: 'mode', label: 'Input mode', type: 'select', values: ['text', 'phonemes', 'sing'], default: 'text' },
  ],
  openAudio: ({ text, options = {} }) => {
    const abort = new AbortController();
    const audio = Readable.from(render(text, options, abort.signal), { objectMode: false });
    audio.once('close', () => abort.abort());
    return audio;
  },
};
