const { spawn } = require('child_process');

const voices = ['en-US', 'en-GB', 'de-DE', 'es-ES', 'fr-FR', 'it-IT'];

module.exports = {
  id: 'pico', label: 'SVOX Pico', aliases: ['pico', 'svox'],
  calibrationGainDb: -0.9,
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: voices, default: 'en-US' },
    // nanotts calls this "speed", but higher values lengthen the speech.
    { id: 'duration', label: 'Duration multiplier', type: 'number', min: 0.2, max: 5, step: 0.05, default: 1 },
    { id: 'pitch', label: 'Pitch multiplier', type: 'number', min: 0.5, max: 2, step: 0.05, default: 1 },
  ],
  createStream: ({ text, options = {} }) => {
    const child = spawn('/usr/local/lib/roverd/tts/pico/stream', [
      voices.includes(options.voice) ? options.voice : 'en-US',
      String(options.duration ?? 1), String(options.pitch ?? 1),
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    // nanotts reads its input from stdin until EOF.
    child.stdin.end(text);
    return child;
  },
};
