const { spawn } = require('child_process');

module.exports = {
  id: 'flite', label: 'Flite', aliases: ['flite', 'f'],
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: ['kal', 'kal16', 'awb', 'rms', 'slt'], default: 'rms' },
    { id: 'duration', label: 'Duration multiplier', type: 'number', min: 0.25, max: 3, step: 0.05, default: 1 },
    { id: 'pitch', label: 'Average pitch (Hz)', type: 'number', min: 50, max: 400, step: 1, default: null,
      byVoice: { rms: { hidden: true } } },
    { id: 'pitchDeviation', label: 'Pitch deviation (Hz)', type: 'number', min: 1, max: 100, step: 1, default: null,
      byVoice: { rms: { hidden: true } } },
  ],
  createStream: ({ text, options = {} }) => {
    const voice = options.voice || 'rms';
    return spawn(
      '/usr/local/lib/roverd/tts/flite/stream',
      [voice, text, String(options.duration ?? 1),
        String(voice === 'rms' ? '' : options.pitch ?? ''),
        String(voice === 'rms' ? '' : options.pitchDeviation ?? '')],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
  },
};
