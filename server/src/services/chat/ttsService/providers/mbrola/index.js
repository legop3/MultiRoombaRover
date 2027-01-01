const { spawn } = require('child_process');
const { readFileSync } = require('fs');

const dir = '/usr/local/lib/roverd/tts/mbrola';
let voices = [];
try {
  voices = readFileSync(`${dir}/voices.txt`, 'utf8').trim().split('\n').filter(Boolean);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}
const defaultVoice = voices.includes('mb-us1') ? 'mb-us1' : voices[0];

module.exports = {
  id: 'mbrola', label: 'MBROLA', aliases: ['mbrola'],
  calibrationGainDb: -0.5,
  voiceCalibrationGainDb: {
    "mb-ic1": 1.9,
    "mb-es1": 1.3,
  },
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: voices, default: defaultVoice,
      help: 'Voices ending in -en read English with that database’s accent.' },
    { id: 'pitch', label: 'Pitch', type: 'number', min: 0, max: 99, step: 1, default: 50 },
    { id: 'speed', label: 'Speaking rate (WPM)', type: 'number', min: 80, max: 450, step: 1, default: 175 },
    { id: 'wordGap', label: 'Word gap (10 ms units)', type: 'number', min: 0, max: 100, step: 1, default: 0 },
  ],
  createStream: ({ text, options = {} }) => {
    const args = ['--stdout', '-v', voices.includes(options.voice) ? options.voice : defaultVoice];
    for (const [id, flag] of Object.entries({ pitch: '-p', speed: '-s', wordGap: '-g' })) {
      if (Number.isFinite(options[id])) args.push(flag, String(Math.round(options[id])));
    }
    // The private data directory holds the databases; eSpeak runs mbrola from PATH.
    return spawn('espeak', [...args, '--', text], {
      env: { ...process.env, ESPEAK_DATA_PATH: dir, PATH: `${dir}/bin:${process.env.PATH}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  },
};
