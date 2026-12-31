const { createWorker } = require('../../pcmWorker');
const voices = require('./voices.json');

const dir = '/usr/local/lib/roverd/tts/coqui';
const worker = createWorker('coqui', `${dir}/venv/bin/python`, [`${dir}/worker.py`]);
const names = Object.keys(voices);

module.exports = {
  id: 'coqui', label: 'Coqui VITS', aliases: ['coqui'],
  calibrationGainDb: 2.7,
  voiceCalibrationGainDb: {
    Czech: 6.0,
    Danish: 0.5,
    Estonian: 0.0,
    Latvian: -0.5,
    Lithuanian: -0.3,
    Maltese: -0.6,
    Portuguese: 0.6,
    Romanian: -0.2,
    Slovak: -0.7,
    Slovenian: -0.2,
    Spanish: 0.8,
    Swedish: 4.2,
  },
  options: [
    { id: 'voice', label: 'Language', type: 'select', values: names, default: 'German',
      help: 'Each voice reads text with its own language’s spelling rules, including English text.' },
    { id: 'speed', label: 'Speed multiplier', type: 'number', min: 0.5, max: 2, step: 0.05, default: 1 },
  ],
  warm: worker.warm,
  dispose: worker.dispose,
  openAudio: ({ text, options = {} }, target) => worker.openAudio({
    text, voice: names.includes(options.voice) ? options.voice : 'German',
    speed: Number.isFinite(options.speed) ? options.speed : 1,
  }, target),
};
