const { parentPort } = require('node:worker_threads');
const playback = require('./playback');
const { getSourceChannels } = require('./sourceMixer');
const { handleHorn } = require('./sources/horn');
const { playCue } = require('./sources/chargeComplete');
const tts = require('./sources/tts');
const mic = require('./sources/mic/playback');
const files = require('./sources/files/playback');
const sstv = require('./sources/sstv/playback');

const commands = {
  ensure: playback.ensure,
  warm: tts.warmProviders,
  remove(id) {
    playback.stop(id);
    tts.disposeProviders(id);
  },
  gains: playback.setGains,
  horn: handleHorn,
  cue: playCue,
  tts: tts.speakToRover,
  micPlay: mic.play,
  micStop: mic.stop,
  filesPlay: files.play,
  filesStop: files.stop,
  sstvPlay: sstv.play,
  sstvStop: sstv.stop,
};

parentPort.postMessage({ event: 'channels', channels: getSourceChannels() });
parentPort.on('message', ({ command, args, requestId }) => {
  try {
    commands[command](...args);
    if (requestId) parentPort.postMessage({ requestId });
  } catch (error) {
    parentPort.postMessage({ requestId, error: error.message, command });
  }
});
