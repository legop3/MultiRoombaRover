const { spawn } = require('child_process');

const installDir = '/usr/local/lib/roverd/tts/dectalk';
const binary = `${installDir}/say-wav`;

// DECtalk's ten built-in voices (`[:name XX]`; letter = first letter of name).
// DECtalk inline `[:...]` commands inside text are passed through untouched
// (Moonbase-Alpha-style), so users can still override voice/pitch inline.
const voices = [
  { name: 'Paul', letter: 'p' },
  { name: 'Harry', letter: 'h' },
  { name: 'Frank', letter: 'f' },
  { name: 'Dennis', letter: 'd' },
  { name: 'Betty', letter: 'b' },
  { name: 'Ursula', letter: 'u' },
  { name: 'Wendy', letter: 'w' },
  { name: 'Rita', letter: 'r' },
  { name: 'Kit', letter: 'k' },
  { name: 'Val', letter: 'v' },
];
const defaultVoice = 'Paul';
const letters = new Map(voices.map((voice) => [voice.name.toLowerCase(), voice.letter]));

// WebSpeak (dectalk.de/webspeak) presets; emitted WAV is then resampled to
// 16 kHz by the shared PCM decoder. `format` token -> label shown in the UI.
const presets = [
  { token: '11025hz', label: '11 kHz' },
  { token: '8000hz', label: '8 kHz' },
  { token: 'moonbase_alpha', label: 'Moonbase Alpha' },
];
const defaultPreset = '11025hz';

module.exports = {
  id: 'dectalk',
  label: 'DECtalk',
  aliases: ['dectalk', 'say'],
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: voices.map((voice) => voice.name), default: defaultVoice },
    { id: 'format', label: 'Preset', type: 'select', values: presets.map((preset) => preset.label), default: presets[0].label },
    { id: 'speed', label: 'Speaking rate (WPM)', type: 'number', min: 75, max: 600, step: 1, default: null },
    { id: 'volume', label: 'Volume (%)', type: 'number', min: 0, max: 100, step: 1, default: 100 },
    { id: 'pitch', label: 'Average pitch (Hz)', type: 'number', min: 50, max: 500, step: 1, default: null },
    { id: 'pitchRange', label: 'Pitch range (%)', type: 'number', min: 0, max: 200, step: 1, default: null },
    // WebSpeak "Enable phonemes" (default on): prefix `[:phone on]` for singing.
    { id: 'phonemes', label: 'Phonemes', type: 'select', values: ['on', 'off'], default: 'on' },
  ],
  createStream: ({ text, options = {} }) => {
    const voice = String(options.voice || defaultVoice).toLowerCase();
    const letter = letters.get(voice) ?? letters.get(defaultVoice.toLowerCase());
    // Accept either the friendly label or the WebSpeak token.
    const requested = String(options.format || '');
    const preset = presets.find((p) => p.label === requested || p.token === requested);
    const token = preset?.token ?? defaultPreset;
    const phonemes = options.phonemes === 'off' ? 'off' : 'on';
    const volume = Math.min(100, Math.max(0, Math.round(options.volume ?? 100)));
    return spawn(binary, [letter, token, phonemes, text,
      String(options.speed ?? ''), String(volume), String(options.pitch ?? ''), String(options.pitchRange ?? '')], { stdio: ['ignore', 'pipe', 'pipe'] });
  },
};
