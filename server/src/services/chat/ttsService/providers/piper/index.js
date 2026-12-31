const { readFileSync } = require('fs');
const { createWorker } = require('../../pcmWorker');
const voices = require('./voices.json');

const dir = '/usr/local/lib/roverd/tts/piper';
const worker = createWorker('piper', `${dir}/venv/bin/python`, [`${dir}/worker.py`]);
const defaultVoice = Object.keys(voices)[0];

// Speaker names of the multi-speaker models, in model ID order.
const speakers = {};
for (const [label, path] of Object.entries(voices)) {
  try {
    const config = JSON.parse(readFileSync(`${dir}/voices/${path.replaceAll('/', '-')}.onnx.json`, 'utf8'));
    const names = Object.entries(config.speaker_id_map ?? {}).sort((a, b) => a[1] - b[1]).map(([name]) => name);
    if (names.length > 1) speakers[label] = names;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
}

module.exports = {
  id: 'piper', label: 'Piper', aliases: ['piper'],
  calibrationGainDb: -6.7,
  voiceCalibrationGainDb: {
    'Northern English Male (UK English)': -4.7,
    'Norman (US English)': -4.9,
    'Reza Ibrahim (US English)': -4.3,
    'Kusal (US English)': -4.2,
    'Joe (US English)': -3.0,
  },
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: Object.keys(voices), default: defaultVoice },
    // Shown only for voices whose model has several speakers.
    { id: 'speaker', label: 'Speaker', type: 'select', values: [], default: null, hidden: true,
      byVoice: Object.fromEntries(Object.entries(speakers).map(([label, names]) => [label, {
        hidden: false, values: names, default: names[0],
      }])) },
    { id: 'duration', label: 'Duration multiplier', type: 'number', min: 0.5, max: 2, step: 0.05, default: null },
    { id: 'noise', label: 'Synthesis variation', type: 'number', min: 0, max: 1, step: 0.05, default: null },
    { id: 'timingNoise', label: 'Timing variation', type: 'number', min: 0, max: 1, step: 0.05, default: null },
  ],
  warm: worker.warm,
  dispose: worker.dispose,
  openAudio: ({ text, options = {} }, target) => worker.openAudio({
    text, voice: Object.hasOwn(voices, options.voice) ? options.voice : defaultVoice,
    speaker: options.speaker,
    duration: options.duration, noise: options.noise, timingNoise: options.timingNoise,
  }, target),
};
