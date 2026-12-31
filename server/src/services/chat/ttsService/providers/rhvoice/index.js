const { spawn } = require('child_process');
const { readFileSync } = require('fs');

const dir = '/usr/local/lib/roverd/tts/rhvoice';
let voices = [];
try {
  voices = readFileSync(`${dir}/voices.txt`, 'utf8').trim().split('\n').filter(Boolean);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const defaultVoice = voices.find((voice) => voice === 'Alan') || voices[0] || 'Alan';

module.exports = {
  id: 'rhvoice', label: 'RHVoice', aliases: ['rhvoice'],
  calibrationGainDb: -0.3,
  voiceCalibrationGainDb: {
    Aleksandr: -3.5,
  },
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: voices, default: defaultVoice },
    { id: 'rate', label: 'Speaking rate multiplier', type: 'number', min: 0.5, max: 2, step: 0.05, default: 1 },
    { id: 'pitch', label: 'Pitch multiplier', type: 'number', min: 0.5, max: 2, step: 0.05, default: 1 },
    { id: 'punctuation', label: 'Speak punctuation', type: 'select', values: ['Default', 'none', 'all'], default: 'Default' },
    { id: 'characters', label: 'Spell out characters', type: 'boolean', default: false },
  ],
  createStream: ({ text, options = {} }) => spawn(`${dir}/stream`, [
    voices.includes(options.voice) ? options.voice : defaultVoice,
    String(options.rate ?? 1), String(options.pitch ?? 1), options.punctuation || 'Default',
    options.characters ? 'characters' : 'text', text,
  ], { stdio: ['ignore', 'pipe', 'pipe'] }),
};
