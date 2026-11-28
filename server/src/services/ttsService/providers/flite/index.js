const { spawn } = require('child_process');

module.exports = {
  id: 'flite', label: 'Flite', aliases: ['flite', 'f'],
  options: [{ id: 'voice', label: 'Voice', type: 'select', values: ['kal', 'rms', 'slt'], default: 'rms' }],
  createStream: ({ text, options = {} }) => spawn(
    '/usr/local/lib/roverd/tts/flite/stream',
    [options.voice || 'rms', text],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  ),
};
