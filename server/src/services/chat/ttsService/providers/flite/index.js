const { spawn } = require('child_process');

const builtIn = ['kal', 'kal16', 'awb', 'rms', 'slt'];
// Runtime voice files: US English speakers and Indic voices with their own
// accents. The helper loads `<file>.flitevox` from the install directory.
const files = Object.fromEntries([
  ...['aew', 'ahw', 'aup', 'axb', 'bdl', 'clb', 'eey', 'fem', 'gka', 'jmk', 'ksp', 'ljm', 'lnh', 'rxr', 'slp']
    .map((name) => [name, `cmu_us_${name}`]),
  ...['ben_rm', 'guj_ad', 'guj_dp', 'guj_kt', 'hin_ab', 'kan_plv', 'mar_aup', 'mar_slp', 'pan_amp', 'tam_sdr', 'tel_kpn', 'tel_sk', 'tel_ss']
    .map((name) => [name, `cmu_indic_${name}`]),
]);
const voices = [...builtIn, ...Object.keys(files)];

module.exports = {
  id: 'flite', label: 'Flite', aliases: ['flite', 'f'],
  calibrationGainDb: -1,
  voiceCalibrationGainDb: {
    kal: -2.7,
    kal16: 4.9,
    awb: -2.2,
    slt: -6.6,
    aup: 1.6,
    bdl: 0.7,
    guj_dp: 0.8,
    mar_aup: 1.2,
    pan_amp: 3.9,
    tam_sdr: 4.3,
    tel_kpn: 1.1,
    tel_ss: 0.6,
  },
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: voices, default: 'rms' },
    { id: 'duration', label: 'Duration multiplier', type: 'number', min: 0.25, max: 3, step: 0.05, default: 1 },
    { id: 'pitch', label: 'Average pitch (Hz)', type: 'number', min: 50, max: 400, step: 1, default: null,
      byVoice: { rms: { hidden: true } } },
    { id: 'pitchDeviation', label: 'Pitch deviation (Hz)', type: 'number', min: 1, max: 100, step: 1, default: null,
      byVoice: { rms: { hidden: true } } },
  ],
  createStream: ({ text, options = {} }) => {
    const voice = voices.includes(options.voice) ? options.voice : 'rms';
    return spawn(
      '/usr/local/lib/roverd/tts/flite/stream',
      [files[voice] ?? voice, text, String(options.duration ?? 1),
        String(voice === 'rms' ? '' : options.pitch ?? ''),
        String(voice === 'rms' ? '' : options.pitchDeviation ?? '')],
      { stdio: ['ignore', 'pipe', 'pipe'] },
    );
  },
};
