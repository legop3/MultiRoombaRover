const { spawn } = require('child_process');

module.exports = {
  id: 'rsynth', label: 'rsynth', aliases: ['rsynth'],
  calibrationGainDb: 1.6,
  options: [
    { id: 'speed', label: 'Duration multiplier', type: 'number', min: 0.25, max: 4, step: 0.05, default: 1 },
    { id: 'pitch', label: 'Base pitch (Hz)', type: 'number', min: 40, max: 400, step: 1, default: 133 },
    { id: 'monotone', label: 'Monotone', type: 'boolean', default: false },
  ],
  createStream: ({ text, options = {} }) => {
    const speed = Number.isFinite(options.speed) ? options.speed : 1;
    const pitch = Number.isFinite(options.pitch) ? Math.round(options.pitch) : 133;
    const child = spawn('/usr/local/lib/roverd/tts/rsynth/stream', [
      String(speed), String(pitch), options.monotone ? 'yes' : 'no',
    ], { stdio: ['pipe', 'pipe', 'pipe'] });
    // Reading the text from stdin keeps leading dashes out of option parsing.
    child.stdin.end(text);
    return child;
  },
};
