// Barcode Scanner Speech
// Purpose: Turns one scan label into a WAV clip for the scanner page.
// Scope: Uses the shared TTS service with no overrides, so the scanner always follows its default engine and voice.
const { createSpeechStream, disposeProviders } = require('../../chat/ttsService');
const { wavHeader } = require('../../chat/ttsService/pcmWorker');

const TTS_TARGET = 'barcode-scanner';
const SAMPLE_RATE = 16000;
let activeSpeech = null;

function stopSpeech() {
  activeSpeech?.stop();
  activeSpeech = null;
}

// Resolves to null when a newer scan replaced this one or the engine produced nothing.
async function synthesizeSpeech(text) {
  // Only the newest scan matters, so a quick rescan never waits behind old speech.
  stopSpeech();
  const speech = createSpeechStream({ text }, TTS_TARGET, TTS_TARGET, SAMPLE_RATE);
  activeSpeech = speech;
  const chunks = [];
  try {
    for await (const chunk of speech.output) chunks.push(chunk);
  } catch (err) {
    // Stopping a replaced clip ends its stream early; that is not a failure.
    if (activeSpeech !== speech) return null;
    throw err;
  }
  if (activeSpeech !== speech || !chunks.length) return null;
  activeSpeech = null;

  const pcm = Buffer.concat(chunks);
  // The shared header is open-ended for live streams. This clip is complete,
  // so give browsers its real size.
  const header = wavHeader(SAMPLE_RATE);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function disposeSpeech() {
  stopSpeech();
  // Speech engines keep worker processes warm per target; release this one's.
  disposeProviders(TTS_TARGET);
}

module.exports = { synthesizeSpeech, disposeSpeech };
