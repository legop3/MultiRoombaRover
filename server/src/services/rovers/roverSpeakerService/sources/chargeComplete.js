const path = require('path');
const { spawn } = require('child_process');
const { attach, FRAME_BYTES, SAMPLE_RATE, registerSourceChannel } = require('../playback');
const logger = require('../../../../globals/logger').child('speakerCue');

const mixerChannel = registerSourceChannel({ id: 'cues', label: 'Cues', defaultGainDb: 0 });

const cue = path.resolve(__dirname, '../../../../../assets/donecharging.wav');
function playCue(roverId) {
  if (!roverId) return;
  let decoder;
  try {
    const detach = attach(roverId, {
      channel: mixerChannel,
      readFrame() {
        if (!decoder) return null;
        const frame = decoder.stdout.read(FRAME_BYTES);
        if (!frame && decoder.stdout.readableEnded) detach();
        return frame;
      },
      close() { decoder?.kill(); },
    });
    decoder = spawn('ffmpeg', ['-nostdin', '-v', 'error', '-i', cue, '-ac', '1', '-ar', String(SAMPLE_RATE),
      '-f', 's16le', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
    decoder.once('error', error => {
      logger.warn('Charge-complete cue failed', { roverId, error: error.message });
      detach();
    });
    decoder.once('close', code => { if (code) detach(); });
  } catch (error) {
    logger.warn('Charge-complete cue unavailable', { roverId, error: error.message });
  }
}

module.exports = { playCue };
