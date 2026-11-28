const { spawn } = require('child_process');

module.exports = {
  id: 'espeak', label: 'eSpeak', aliases: ['espeak', 'e'],
  options: [{ id: 'pitch', label: 'Pitch', type: 'number', min: 0, max: 99, step: 10, default: 50 }],
  createStream: ({ text, options = {} }) => spawn('espeak', ['--stdout', '-p', String(Math.round(options.pitch ?? 50)), text], { stdio: ['ignore', 'pipe', 'pipe'] }),
};
