const { spawn } = require('child_process');
const { readFileSync } = require('fs');

const installDir = '/usr/local/lib/roverd/tts/espeak';
const engineDefault = 'Default';
function readChoices(name) {
  try {
    return [...new Set([engineDefault, ...readFileSync(`${installDir}/${name}.txt`, 'utf8').split(/\s+/).filter(Boolean)])];
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return [engineDefault];
  }
}
const voices = readChoices('voices');
const variants = readChoices('variants');

module.exports = {
  id: 'espeak', label: 'eSpeak', aliases: ['espeak', 'e'],
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: voices, default: engineDefault },
    { id: 'variant', label: 'Voice variant', type: 'select', values: variants, default: engineDefault },
    { id: 'pitch', label: 'Pitch', type: 'number', min: 0, max: 99, step: 1, default: 50 },
    { id: 'speed', label: 'Speaking rate (WPM)', type: 'number', min: 80, max: 450, step: 1, default: 175 },
    { id: 'amplitude', label: 'Amplitude', type: 'number', min: 0, max: 200, step: 1, default: 100 },
    { id: 'wordGap', label: 'Word gap (10 ms units)', type: 'number', min: 0, max: 100, step: 1, default: 0 },
    { id: 'capitals', label: 'Capital emphasis', type: 'number', min: 0, max: 100, step: 1, default: 0,
      help: '0 is off, 1 plays a sound, 2 says “capitals”, and higher values raise the pitch.' },
    { id: 'lineLength', label: 'Short line break (characters)', type: 'number', min: 0, max: 250, step: 1, default: 0 },
    { id: 'punctuation', label: 'Speak punctuation', type: 'boolean', default: false },
    { id: 'finalPause', label: 'Final sentence pause', type: 'boolean', default: true },
  ],
  createStream: ({ text, options = {} }) => {
    const args = ['--stdout', '-p', String(options.pitch ?? 50)];
    const base = voices.includes(options.voice) && options.voice !== engineDefault ? options.voice : '';
    const variant = variants.includes(options.variant) && options.variant !== engineDefault ? options.variant : '';
    if (base || variant) args.push('-v', variant ? `${base || 'default'}+${variant}` : base);
    for (const [id, flag] of Object.entries({ speed: '-s', amplitude: '-a', wordGap: '-g', capitals: '-k', lineLength: '-l' })) {
      if (Number.isFinite(options[id])) args.push(flag, String(Math.round(options[id])));
    }
    if (options.punctuation) args.push('--punct');
    if (options.finalPause === false) args.push('-z');
    return spawn('espeak', [...args, '--', text], { stdio: ['ignore', 'pipe', 'pipe'] });
  },
};
