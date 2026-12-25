const { spawn } = require('child_process');

const voices = ['male', 'female', 'large_child', 'small_child', 'baby'];

module.exports = {
  id: 'gnuspeech', label: 'Gnuspeech', aliases: ['gnuspeech'],
  calibrationGainDb: 0.8,
  voiceCalibrationGainDb: {
    large_child: -0.8,
    small_child: -1.0,
    baby: -1.0,
  },
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: voices, default: 'male' },
    { id: 'tempo', label: 'Tempo multiplier', type: 'number', min: 0.25, max: 3, step: 0.05, default: 1 },
    { id: 'pitch', label: 'Pitch offset (semitones)', type: 'number', min: -24, max: 24, step: 0.5, default: -4 },
  ],
  createStream: ({ text, options = {} }) => {
    // The wrapper writes these values into a config file, so pass only
    // validated numbers and catalog voices.
    const tempo = Number.isFinite(options.tempo) ? Math.min(3, Math.max(0.25, options.tempo)) : 1;
    const pitch = Number.isFinite(options.pitch) ? Math.min(24, Math.max(-24, options.pitch)) : -4;
    return spawn('/usr/local/lib/roverd/tts/gnuspeech/stream', [
      voices.includes(options.voice) ? options.voice : 'male', tempo.toFixed(2), pitch.toFixed(1), text,
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
  },
};
