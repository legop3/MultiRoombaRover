const { readFileSync } = require('fs');
const { createWorker } = require('../../pcmWorker');

const dir = '/usr/local/lib/roverd/tts/retropack';
// One worker per playback destination serves every pack engine. Engines
// initialise on first use and stay loaded, so idle destinations do not hold
// every emulator each.
const worker = createWorker('retropack', `${dir}/worker`, []);

let catalog = {};
try {
  catalog = JSON.parse(readFileSync(`${dir}/catalog.json`, 'utf8'));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

// Gains are measured at the shared decoder output per the provider guide.
const engines = [
  { engine: 'sam', label: 'SAM (Software Automatic Mouth)', aliases: [], gain: -1.5 },
  { engine: 'sapi4', label: 'Microsoft SAPI 4', aliases: ['opensapi4'], gain: -0.3, voiceGains: { 'Female Whisper': 4.0 } },
  { engine: 'truevoice', label: 'Centigram TruVoice', aliases: ['opentv', 'tv'], gain: 1.5, voiceGains: { 'Eager Eddie': -0.5, 'Grandpa Amos': -0.2, 'Alex': -0.5, 'Wanda': -0.7, 'Julia': -0.3 } },
  { engine: 'stspeech', label: 'Atari ST Speech', aliases: ['atari'], gain: -0.2 },
  { engine: 'smoothtalker', label: 'SmoothTalker (Dr. Sbaitso)', aliases: ['sbaitso'], gain: -0.6 },
  { engine: 'monologue', label: 'Monolog / ProVoice', aliases: ['monolog', 'provoice'], gain: -0.2 },
  { engine: 'prose2000', label: 'Prose 2000', aliases: [], gain: 0.3 },
  { engine: 'doubletalkpc', label: 'DoubleTalk PC', aliases: ['doubletalk'], gain: -0.7 },
  { engine: 'bestspeech', label: 'BeSTspeech / Keynote Gold', aliases: ['keynote'], gain: -0.8, voiceGains: { 'wendy': 0.8, 'ghost': 5.0 } },
  { engine: 'softvoice', label: 'SoftVoice', aliases: [], gain: 0.3, voiceGains: { 'Child': -1.2, 'The Fly': -2.3, 'Robotoid': -2.9, 'Colossus': -2.0, 'Munchkin': 5.2, 'Troll': -1.2 } },
  { engine: 'echotalk', label: 'Echo II Textalker', aliases: ['echo', 'textalker'], gain: -0.2 },
  { engine: 'mssam', label: 'Microsoft SAPI 5', aliases: ['sapi5'], gain: -0.5 },
  { engine: 'onecore', label: 'Microsoft OneCore', aliases: [], gain: 0.0 },
  { engine: 'lhtts', label: 'L&H TTS3000', aliases: ['lh', 'tts3000'], gain: 0.3, voiceGains: { 'Wanda (American English)': 1.8, 'Biff (American English)': 2.3, 'Eager Eddie (American English)': 2.0, 'Sidney (American English)': 3.6, 'Peter (American English)': 2.0, 'Stefano (Italian)': 2.7 } },
  { engine: 'outspoken', label: 'MacInTalk 1, 2, 3 & Pro (OutSpoken)', aliases: ['macintalk'], gain: -0.7 },
  { engine: 'tigerspeech', id: 'tiger', label: 'Mac OS X Tiger', aliases: [], gain: -0.5 },
  { engine: 'leopardspeech', id: 'leopard', label: 'Mac OS X Leopard', aliases: [], gain: -0.5, voiceGains: { 'Whisper': -2.8 } },
  { engine: 'lionspeech', id: 'lion', label: 'Mac OS X Lion', aliases: [], gain: -0.5, voiceGains: { 'Whisper': -3.0 } },
];

module.exports = engines.map(({ engine, id = engine, label, aliases, gain, voiceGains }) => {
  const { voices = [], rate = false, pitch = false } = catalog[engine] || {};
  const options = [];
  // Single-voice engines need no selector.
  if (voices.length > 1) options.push({ id: 'voice', label: 'Voice', type: 'select', values: voices, default: voices[0] });
  if (rate) options.push({ id: 'rate', label: 'Speaking rate', type: 'number', min: 0, max: 100, step: 1, default: 50 });
  if (pitch) options.push({ id: 'pitch', label: 'Pitch', type: 'number', min: 0, max: 100, step: 1, default: 50 });
  return {
    id, label, aliases: [id, ...aliases],
    calibrationGainDb: gain,
    voiceCalibrationGainDb: voiceGains,
    options,
    warm: worker.warm,
    dispose: worker.dispose,
    openAudio: ({ text, options: values = {} }, target) => worker.openAudio({
      engine, text,
      voice: voices.includes(values.voice) ? values.voice : voices[0],
      rate: rate && Number.isFinite(values.rate) ? values.rate : 50,
      pitch: pitch && Number.isFinite(values.pitch) ? values.pitch : 50,
    }, target),
  };
});
