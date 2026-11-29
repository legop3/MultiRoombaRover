const { spawn } = require('child_process');
const { readFileSync } = require('fs');

const installDir = '/usr/local/lib/roverd/tts/opentv';
const binary = `${installDir}/opentv-stream`;
let voices = [];
try {
  voices = readFileSync(`${installDir}/voices.txt`, 'utf8').trim().split('\n').filter(Boolean);
} catch (error) {
  // Source-only development checkouts don't have the container's provider files.
  if (error.code !== 'ENOENT') throw error;
}
const defaultVoice = voices[0] || 'Peter (en)';
const englishVoice = (voice) => /\(en(?:-GB)?\)$/.test(voice);
const restricted = Object.fromEntries(voices.filter((voice) => !englishVoice(voice))
  .map((voice) => [voice, { hidden: true }]));

const extensions = [
  ['extendedRate', 'Extended rate', 0x01],
  ['clarity', 'Clarity improvements', 0x02],
  ['extendedPitch', 'Extended pitch', 0x04],
  ['contour', 'Intonation contour improvements', 0x08],
  ['pitchFloor', 'Pitch floor improvements', 0x10],
  ['camelCase', 'Split camel-case words', 0x40],
];

module.exports = {
  id: 'opentv',
  label: 'OpenTV (TruVoice)',
  aliases: ['opentv', 'truvoice'],
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: voices, default: defaultVoice },
    { id: 'rate', label: 'Speaking rate (WPM)', type: 'number', min: 46, max: 400, step: 1, default: null },
    { id: 'pitch', label: 'Pitch', type: 'number', min: 50, max: 500, step: 1, default: null },
    { id: 'volume', label: 'Volume (%)', type: 'number', min: 0, max: 100, step: 1, default: 100 },
    { id: 'sampleRate', label: 'Sample rate (Hz)', type: 'select', values: ['11025', '8000'], default: '11025' },
    { id: 'phonemes', label: 'Read as TruVoice phonemes', type: 'boolean', default: false, byVoice: restricted },
    ...extensions.map(([id, label]) => ({ id, label, type: 'boolean', default: true })),
  ],
  createStream: ({ text, options = {} }) => {
    const voice = options.voice || defaultVoice;
    const maxRate = options.extendedRate === false ? (englishVoice(voice) ? 253 : 237) : 400;
    const mask = extensions.reduce((value, [id, , bit]) => options[id] === false ? value : value | bit, 0);
    return spawn(binary, [
      voice, text, String(options.sampleRate ?? 11025),
      String(Number.isFinite(options.rate)
        ? Math.min(options.rate, maxRate) : ''), String(options.pitch ?? ''),
      String(Math.round((options.volume ?? 100) * 65535 / 100)), String(mask),
      options.phonemes && englishVoice(voice) ? 'phonemes' : 'text',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
  },
};
