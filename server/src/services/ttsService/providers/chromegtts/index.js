const { createWorker } = require('../../pcmWorker');

const worker = createWorker('chromegtts', '/usr/local/lib/roverd/tts/chromegtts/chromegtts-wav', ['--worker']);

module.exports = {
  id: 'chromegtts', label: 'Google speech', aliases: ['chromegtts', 'googletts', 'gtts', 'google'],
  calibrationGainDb: -4.3,
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: ['sfg', 'iob', 'iog', 'iol', 'iom', 'tpc', 'tpd', 'tpf'], default: 'tpf' },
    { id: 'pitch', label: 'Pitch', type: 'number', min: 0.5, max: 2, step: 0.25, default: 1 },
    { id: 'speed', label: 'Speed', type: 'number', min: 0.5, max: 2, step: 0.25, default: 1 },
  ],
  warm: worker.warm,
  dispose: worker.dispose,
  openAudio: ({ text, options = {} }, target) => worker.openAudio({
    text, voice: options.voice || 'tpf', pitch: options.pitch ?? 1, speed: options.speed ?? 1,
  }, target),
};
