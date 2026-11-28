const { spawn } = require('child_process');

module.exports = {
  id: 'flite', label: 'Flite', aliases: ['flite', 'f'],
  options: [{ id: 'voice', label: 'Voice', type: 'select', values: ['kal', 'rms', 'slt', 'ksp', 'bdl'], default: 'rms' }],
  createStream: ({ text, options = {} }) => spawn('flite', ['-voice', options.voice || 'rms', '-t', text, '-o', '/dev/stdout'], { stdio: ['ignore', 'pipe', 'pipe'] }),
};
