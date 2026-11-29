const { readFileSync } = require('fs');
const { createWorker } = require('../../pcmWorker');
const { blend } = require('./blend');

const dir = '/usr/local/lib/roverd/tts/outspoken';
const ralph = 'Ralph';
const zarvox = 'Zarvox';
const auto = 'AUTO-inspired';
const main = createWorker('outspoken', 'python3', [`${dir}/worker.py`]);
const layer = createWorker('outspoken-layer', 'python3', [`${dir}/worker.py`]);
let voices = [];
try {
  voices = readFileSync(`${dir}/voices.txt`, 'utf8').trim().split('\n').filter(Boolean);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const canBlend = voices.includes(ralph) && voices.includes(zarvox);

module.exports = {
  id: 'outspoken',
  label: 'OutSpoken (MacInTalk 3)',
  aliases: ['outspoken', 'macintalk3', 'macintalk'],
  calibrationGainDb: -5.3,
  voiceCalibrationGainDb: {
    Albert: -3.9,
    'Bad News': -4.8,
    Bahh: -3,
    Bells: -7,
    Boing: -4.6,
    Bubbles: -2.9,
    Cellos: -4.6,
    Deranged: -5.2,
    Fred: -6.7,
    'Good News': -6.6,
    Hysterical: -4.8,
    Junior: -7.3,
    Kathy: -7.6,
    'Pipe Organ': -4.5,
    Princess: -8,
    Trinoids: -4.6,
    Whisper: -1.4,
    Zarvox: -5.2,
    [auto]: -3,
  },
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: canBlend ? [...voices, auto] : voices, default: ralph },
    { id: 'rate', label: 'Speaking rate (WPM)', type: 'number', min: 60, max: 500, step: 1, default: 175 },
    { id: 'pitch', label: 'Pitch offset (semitones)', type: 'number', min: -12, max: 12, step: 0.1, default: 0 },
    { id: 'inflection', label: 'Inflection', type: 'number', min: 0, max: 100, step: 1, default: 50 },
    { id: 'numbers', label: 'Read numbers as', type: 'select', values: ['words', 'digits', 'native'], default: 'words' },
  ],
  warm(target) {
    main.warm(target);
    if (canBlend) layer.warm(target);
  },
  dispose(target) {
    main.dispose(target);
    layer.dispose(target);
  },
  openAudio({ text, options = {} }, target) {
    const request = {
      text, voice: voices.includes(options.voice) ? options.voice : ralph,
      rate: options.rate ?? 175, pitch: options.pitch ?? 0,
      inflection: options.inflection ?? 50, numbers: options.numbers ?? 'words',
    };
    if (!canBlend || options.voice !== auto) return main.openAudio(request, target);
    return blend(
      main.openAudio({ ...request, voice: ralph, pitch: request.pitch - 2 }, target),
      layer.openAudio({ ...request, voice: zarvox }, target),
    );
  },
};
