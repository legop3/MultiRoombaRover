const { spawn } = require('child_process');
const { PassThrough, Readable, pipeline } = require('stream');
const logger = require('../../../../../globals/logger').child('pockettts');
const voices = require('./voices.json');

const dir = '/usr/local/lib/roverd/tts/pockettts';
const workers = new Map();
const retries = new Map();
const STALL_MS = 15000;

function warm(target) {
  if (workers.has(target)) return workers.get(target);
  clearTimeout(retries.get(target));
  retries.delete(target);
  const child = spawn(`${dir}/pocket-tts`, [
    'serve', '--host', '127.0.0.1', '--port', '0', '--language', 'english_18m_2026-10',
  ], {
    env: { ...process.env, HF_HOME: `${dir}/cache`, RAYON_NUM_THREADS: '2' },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const ready = new Promise((resolve, reject) => {
    let diagnostic = '';
    const timeout = setTimeout(() => {
      reject(new Error('Pocket TTS startup timed out'));
      child.kill('SIGKILL');
    }, 60000);
    timeout.unref();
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
      const error = new Error(`Pocket TTS worker exited (${code}): ${diagnostic.trim()}`);
      reject(error);
      if (workers.get(target)?.child !== child) return;
      workers.delete(target);
      logger.warn(error.message, { target: String(target) });
      retries.set(target, setTimeout(() => warm(target), 1000).unref());
    });
  });
  ready.catch(() => {});
  const worker = { child, ready };
  workers.set(target, worker);
  return worker;
}

function dispose(target) {
  clearTimeout(retries.get(target));
  retries.delete(target);
  const worker = workers.get(target);
  if (!worker) return;
  workers.delete(target);
  worker.child.kill('SIGKILL');
}

process.once('exit', () => {
  for (const target of workers.keys()) dispose(target);
});

async function* streamAudio({ text, options = {} }, target, abort) {
  const worker = warm(target);
  const voice = voices.includes(options.voice) ? options.voice : voices[0];

  async function readWithDeadline(read) {
    const timeout = setTimeout(() => {
      abort.abort(new Error('Pocket TTS stopped producing output'));
      if (workers.get(target) === worker) {
        dispose(target);
        warm(target);
      }
    }, STALL_MS);
    timeout.unref();
    try {
      return await read();
    } finally {
      clearTimeout(timeout);
    }
  }

  const address = await worker.ready;
  abort.signal.throwIfAborted();
  const body = new URLSearchParams({ text });
  if (voice !== voices[0]) body.set('voice_url', voice);
  const response = await readWithDeadline(() => fetch(`${address}/tts`, {
    method: 'POST', signal: abort.signal, body,
  }));
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    throw new Error(`Pocket TTS returned HTTP ${response.status}`);
  }
  const reader = response.body.getReader();
  try {
    while (true) {
      // Do not run the engine watchdog while playback is applying backpressure.
      const { done, value } = await readWithDeadline(() => reader.read());
      if (done) return;
      yield Buffer.from(value);
    }
  } finally {
    reader.releaseLock();
  }
}

module.exports = {
  id: 'pockettts', label: 'Pocket TTS', aliases: ['pockettts', 'pocket-tts'],
  calibrationGainDb: -6.3,
  voiceCalibrationGainDb: {
    charles: -5.5,
  },
  options: [{ id: 'voice', label: 'Voice', type: 'select', values: voices, default: voices[0] }],
  warm,
  dispose,
  openAudio: (payload, target) => {
    const abort = new AbortController();
    const output = new PassThrough({ highWaterMark: 8192 });
    output.once('close', () => abort.abort());
    pipeline(Readable.from(streamAudio(payload, target, abort), { objectMode: false }), output, () => {});
    return output;
  },
};
