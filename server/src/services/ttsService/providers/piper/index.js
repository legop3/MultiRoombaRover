const { createWorker } = require('../../pcmWorker');
const voices = require('./voices.json');

const dir = '/usr/local/lib/roverd/tts/piper';
const worker = createWorker('piper', `${dir}/venv/bin/python`, [`${dir}/worker.py`]);
const defaultVoice = Object.keys(voices)[0];

module.exports = {
  id: 'piper', label: 'Piper', aliases: ['piper'],
  calibrationGainDb: -7.4,
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: Object.keys(voices), default: defaultVoice },
    { id: 'duration', label: 'Duration multiplier', type: 'number', min: 0.5, max: 2, step: 0.05, default: null },
    { id: 'noise', label: 'Synthesis variation', type: 'number', min: 0, max: 1, step: 0.05, default: null },
    { id: 'timingNoise', label: 'Timing variation', type: 'number', min: 0, max: 1, step: 0.05, default: null },
  ],
  warm: worker.warm,
  dispose: worker.dispose,
  openAudio: ({ text, options = {} }, target) => worker.openAudio({
    text, voice: Object.hasOwn(voices, options.voice) ? options.voice : defaultVoice,
    duration: options.duration, noise: options.noise, timingNoise: options.timingNoise,
  }, target),
};
