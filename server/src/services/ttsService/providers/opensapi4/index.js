const { createWorker } = require('../../pcmWorker');

const installDir = '/usr/local/lib/roverd/tts/opensapi4';
const binary = `${installDir}/opensapi4`;
const worker = createWorker('opensapi4', binary, ['stream']);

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

// Ranges from the installed release's voice catalog. Variants inherit the
// base voice's ranges except for the explicitly listed RoboSoft voices.
const ranges = Object.fromEntries(voices.map((voice) => {
  const special = {
    Sam: [50, 200, 450],
    'RoboSoft One': [37, 150, 390],
    'RoboSoft Two': [60, 240, 390],
    'RoboSoft Five': [60, 240, 390],
    'RoboSoft Six': [50, 200, 390],
  };
  const female = /^(Mary|Female Whisper|RoboSoft Four)/.test(voice);
  const [min, max, speed] = special[voice] ?? (female ? [84, 338, 510] : [56, 226, 510]);
  const rates = voice.endsWith('(for Telephone)') ? ['8000', '11025'] : ['22050', '16000', '8000'];
  return [voice, { pitch: { min, max }, speed: { min: 30, max: speed }, sampleRate: { values: ['Default', ...rates] } }];
}));

function resolveNumber(value, { min, max }) {
  return Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : undefined;
}

module.exports = {
  id: 'opensapi4',
  label: 'SAPI 4 classic voices',
  aliases: ['opensapi4', 'sapi4'],
  calibrationGainDb: -4.3,
  voiceCalibrationGainDb: {
    Mary: -6.2,
    'Mary (for Telephone)': -6.1,
    'Female Whisper': 3.9,
    'RoboSoft One': -2.4,
  },
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: voices, default: defaultVoice },
    { id: 'speed', label: 'Speaking rate (WPM)', type: 'number', step: 1, default: null,
      byVoice: Object.fromEntries(voices.map((voice) => [voice, ranges[voice].speed])) },
    { id: 'pitch', label: 'Pitch (Hz)', type: 'number', step: 1, default: null,
      byVoice: Object.fromEntries(voices.map((voice) => [voice, ranges[voice].pitch])) },
    { id: 'sampleRate', label: 'Sample rate (Hz)', type: 'select', default: 'Default',
      byVoice: Object.fromEntries(voices.map((voice) => [voice, ranges[voice].sampleRate])) },
    { id: 'bitDepth', label: 'Bit depth', type: 'select', values: ['Default', '8', '16'], default: 'Default' },
    { id: 'ipa', label: 'Read as IPA phonemes', type: 'boolean', default: false },
    { id: 'tagged', label: 'Interpret SAPI speech tags', type: 'boolean', default: false },
  ],
  warm: worker.warm,
  dispose: worker.dispose,
  openAudio: ({ text, options = {} }, target) => {
    const voice = Object.hasOwn(ranges, options.voice) ? options.voice : defaultVoice;
    const { pitch, speed, sampleRate } = ranges[voice];
    return worker.openAudio({
      text, voice,
      pitch: resolveNumber(options.pitch, pitch),
      speed: resolveNumber(options.speed, speed),
      rate: sampleRate.values.includes(options.sampleRate) ? Number(options.sampleRate) || undefined : undefined,
      bits: ['8', '16'].includes(options.bitDepth) ? Number(options.bitDepth) : undefined,
      tagged: options.tagged === true,
      ipa: options.ipa === true,
    }, target);
  },
};
