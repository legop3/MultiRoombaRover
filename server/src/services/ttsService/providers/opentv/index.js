const { spawn } = require('child_process');
const { readFileSync } = require('fs');

const installDir = '/usr/local/lib/roverd/tts/opentv';
const binary = `${installDir}/opentv-stream`;
let voices = [];
try {
  voices = readFileSync(`${installDir}/voices.txt`, 'utf8').trim().split('\n').filter(Boolean);
} catch (error) {
  // Source-only development checkouts don't have the container's provider files.
  if (error.code !== 'ENOENT') throw error;
}
const defaultVoice = voices[0] || 'Peter (en)';

module.exports = {
  id: 'opentv',
  label: 'OpenTV (TruVoice)',
  aliases: ['opentv', 'truvoice'],
  options: [{ id: 'voice', label: 'Voice', type: 'select', values: voices, default: defaultVoice }],
  createStream: ({ text, options = {} }) => spawn(binary, [options.voice || defaultVoice, text], {
    stdio: ['ignore', 'pipe', 'pipe'],
  }),
};
