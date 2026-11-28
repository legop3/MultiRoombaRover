const { spawn } = require('child_process');

const installDir = '/usr/local/lib/roverd/tts/opensapi4';
const binary = `${installDir}/opensapi4`;

// Classic SAPI 4 voices reproduced sample-for-sample by OpenSAPI4 (MIT code;
// proprietary voice data packs are downloaded at install time, never vendored
// here; upstream is independent of, and not affiliated with, Microsoft).
// Names match `opensapi4 voices` on the pinned release.
const voices = [
  'Sam',
  'Mary', 'Mary (for Telephone)', 'Mary in Hall', 'Mary in Stadium', 'Mary in Space',
  'Female Whisper', 'RoboSoft Four', 'RoboSoft Five', 'RoboSoft Six',
  'Mike', 'Mike (for Telephone)', 'Mike in Hall', 'Mike in Stadium', 'Mike in Space',
  'Male Whisper', 'RoboSoft One', 'RoboSoft Two', 'RoboSoft Three',
];
const defaultVoice = 'Sam';

module.exports = {
  id: 'opensapi4',
  label: 'SAPI 4 classic voices',
  aliases: ['opensapi4', 'sapi4'],
  options: [{ id: 'voice', label: 'Voice', type: 'select', values: voices, default: defaultVoice }],
  createStream: ({ text, options = {} }) => spawn(binary, [
    'speak',
    '-voice', options.voice || defaultVoice,
    // Chat text must not be read as classic SAPI 4 \...\ markup.
    '-untagged',
    // WAV (mono PCM16, 22050/8000 Hz) on stdout for the shared PCM decoder.
    '-output', '-',
    '--', text,
  ], { stdio: ['ignore', 'pipe', 'pipe'] }),
};
