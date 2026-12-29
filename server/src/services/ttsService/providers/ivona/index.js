const { readFileSync } = require('fs');
const { createWorker } = require('../../pcmWorker');

const dir = '/usr/local/lib/roverd/tts/ivona';
const worker = createWorker('ivona', `${dir}/worker`, []);

let voices = {};
try {
  voices = JSON.parse(readFileSync(`${dir}/voices.json`, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const names = Object.keys(voices);
const defaultVoice = names[0] || 'Default';

module.exports = {
  id: 'ivona', label: 'IVONA', aliases: ['ivona'],
  // Measured at the shared decoder output with mono 48 kHz PCM per the
  // provider guide, using statement, question, and exclamation phrases in each
  // voice's language. Amy is the default voice; the others use their own
  // absolute gains.
  calibrationGainDb: -8.5,
  voiceCalibrationGainDb: {
    'Brian (British English male)': -7.9,
    'Emma (British English female)': -9.4,
    'Eric (US English male)': -8.4,
    'Ivy (US English female)': -7.1,
    'Jennifer (US English female)': -4.5,
    'Joey (US English male)': -3.3,
    'Justin (US English male)': -2.6,
    'Kendra (US English female)': -4.0,
    'Kimberly (US English female)': -6.3,
    'Miguel (Spanish (US) male)': -5.4,
    'Nicole (Australian English female)': -6.8,
    'Penélope (Spanish (US) female)': -5.0,
    'Russell (Australian English male)': -6.2,
    'Salli (US English female)': -4.9,
  },
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: names.length ? names : [defaultVoice], default: defaultVoice },
    { id: 'rate', label: 'Speaking rate', type: 'number', min: -10, max: 10, step: 1, default: 0,
      help: '−10 is slowest, 10 is fastest, and 0 is the voice default.' },
  ],
  warm: worker.warm,
  dispose: worker.dispose,
  openAudio: ({ text, options = {} }, target) => worker.openAudio({
    text,
    voice: Object.hasOwn(voices, options.voice) ? voices[options.voice] : voices[defaultVoice],
    rate: Number.isFinite(options.rate) ? Math.max(-10, Math.min(10, Math.round(options.rate))) : 0,
  }, target),
};
