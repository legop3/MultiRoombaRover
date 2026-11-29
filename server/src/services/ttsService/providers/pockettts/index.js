const { spawn } = require('child_process');
const { PassThrough, Readable, pipeline } = require('stream');
const logger = require('../../../../globals/logger').child('pockettts');
const voices = require('./voices.json');

const dir = '/usr/local/lib/roverd/tts/pockettts';
let worker;
let ready;

function warm() {
  if (worker) return ready;
  const child = spawn(`${dir}/pocket-tts`, [
    'serve', '--host', '127.0.0.1', '--port', '0', '--language', 'english_18m_2026-10',
  ], {
    env: { ...process.env, HF_HOME: `${dir}/cache`, RAYON_NUM_THREADS: '2' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  worker = child;
  ready = new Promise((resolve, reject) => {
    let diagnostic = '';
    const stop = () => child.kill();
    const timeout = setTimeout(() => {
      reject(new Error('Pocket TTS startup timed out'));
      stop();
    }, 60000);
    timeout.unref();
    process.once('exit', stop);
    child.stderr.on('data', (data) => {
      diagnostic = (diagnostic + data).slice(-4000);
      const address = diagnostic.match(/Server running on (http:\/\/127\.0\.0\.1:\d+)/)?.[1];
      if (address) {
        clearTimeout(timeout);
        resolve(address);
      }
    });
    child.once('error', (error) => { diagnostic = error.message; });
    child.once('close', (code) => {
      clearTimeout(timeout);
      process.off('exit', stop);
      worker = null;
      const error = new Error(`Pocket TTS worker exited (${code}): ${diagnostic.trim()}`);
      reject(error);
      logger.warn(error.message);
    });
  });
  ready.catch(() => {});
  return ready;
}

module.exports = {
  id: 'pockettts', label: 'Pocket TTS', aliases: ['pockettts', 'pocket-tts'],
  options: [{ id: 'voice', label: 'Voice', type: 'select', values: voices, default: voices[0] }],
  warm,
  openAudio: ({ text, options = {} }) => {
    const output = new PassThrough({ highWaterMark: 8192 });
    const abort = new AbortController();
    output.once('close', () => abort.abort());
    const voice = voices.includes(options.voice) ? options.voice : voices[0];
    warm().then(async (address) => {
      if (output.destroyed) return;
      const response = await fetch(`${address}/tts`, {
        method: 'POST', signal: abort.signal, body: new URLSearchParams({ text, voice_url: voice }),
      });
      if (!response.ok || !response.body) {
        await response.body?.cancel();
        throw new Error(`Pocket TTS returned HTTP ${response.status}`);
      }
      pipeline(Readable.fromWeb(response.body), output, () => {});
    }).catch((error) => output.destroy(error));
    return output;
  },
};
