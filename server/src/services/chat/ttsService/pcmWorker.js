const { spawn } = require('child_process');
const { PassThrough } = require('stream');
const logger = require('../../../globals/logger');

function wavHeader(rate) {
  const header = Buffer.from('52494646ffffffff57415645666d7420100000000100010000000000000000000200100064617461ffffffff', 'hex');
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  return header;
}

const STALL_MS = 15000;
const RESTART_DELAY_MS = 1000;

function createWorker(name, binary, args) {
  const destinations = new Map();
  const log = logger.child(name);

  function warm(target) {
    if (destinations.has(target)) return destinations.get(target);
    const state = { target, queue: [], primary: null, spare: null, retry: null };
    destinations.set(target, state);
    state.primary = spawnWorker(state);
    state.spare = spawnWorker(state);
    return state;
  }

  function dispose(target) {
    const state = destinations.get(target);
    if (!state) return;
    destinations.delete(target);
    clearTimeout(state.retry);
    for (const job of state.queue.splice(0)) job.output.destroy();
    for (const worker of [state.primary, state.spare]) {
      if (!worker) continue;
      worker.job?.output.destroy();
      worker.stop();
    }
  }

  function dispatch(state) {
    const worker = state.primary;
    if (!worker || worker.stopping || worker.job) return;
    const job = state.queue.shift();
    if (!job) return;
    worker.job = job;
    worker.armWatchdog();
    worker.child.stdin.write(JSON.stringify(job.request) + '\n');
  }

  function spawnWorker(state) {
    const child = spawn(binary, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    let diagnostic = '';
    let watchdog;
    const worker = { child, job: null, stopping: false, stop, armWatchdog };

    function stop() {
      if (worker.stopping) return;
      worker.stopping = true;
      clearTimeout(watchdog);
      child.kill('SIGKILL');
    }

    function armWatchdog() {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        diagnostic = 'Synthesis stopped producing output';
        stop();
      }, STALL_MS);
      watchdog.unref();
    }

    async function receive() {
      let pending = '';
      child.stdout.setEncoding('utf8');
      for await (const chunk of child.stdout) {
        pending += chunk;
        let newline;
        while (!worker.stopping && (newline = pending.indexOf('\n')) >= 0) {
          const message = JSON.parse(pending.slice(0, newline));
          pending = pending.slice(newline + 1);
          const job = worker.job;
          if (!job) throw new Error('Unexpected worker response');
          const { output } = job;
          clearTimeout(watchdog);
          if (message.done || message.type === 'done' || message.type === 'error' || message.error) {
            worker.job = null;
            if (message.error || message.type === 'error') output.destroy(new Error(message.error || 'Synthesis failed'));
            else output.end();
            state.spare ??= spawnWorker(state);
            dispatch(state);
            continue;
          }
          if (message.type === 'format') {
            if (message.channels !== 1 || ![8, 16].includes(message.bits)) {
              throw new Error('Unsupported worker sample format');
            }
            job.bits = message.bits;
            output.write(wavHeader(message.sampleRate));
          } else {
            let audio = Buffer.from(message.audio || message.data, 'base64');
            if (job.bits === 8) {
              const pcm = Buffer.allocUnsafe(audio.length * 2);
              for (let index = 0; index < audio.length; index++) {
                pcm.writeInt16LE((audio[index] - 128) << 8, index * 2);
              }
              audio = pcm;
            }
            // Playback pacing is not an engine stall. A destroyed stream may
            // never complete a pending transform write, so also wait for close.
            if (!output.destroyed && !output.write(audio)) {
              await new Promise((resolve) => {
                function resume() {
                  output.off('drain', resume);
                  output.off('close', resume);
                  resolve();
                }
                output.once('drain', resume);
                output.once('close', resume);
              });
            }
          }
          if (!worker.stopping) armWatchdog();
        }
      }
    }

    child.stderr.on('data', (data) => { diagnostic = (diagnostic + data).slice(-4000); });
    child.on('error', (error) => { diagnostic = error.message; });
    child.stdin.on('error', () => stop());
    child.on('close', (code) => {
      clearTimeout(watchdog);
      const error = new Error(`${name} worker exited (${code}): ${diagnostic.trim()}`);
      worker.job?.output.destroy(error);
      if (destinations.get(state.target) !== state) return;
      if (state.spare === worker) state.spare = null;
      if (state.primary === worker) {
        state.primary = state.spare;
        state.spare = null;
        log.warn(error.message, { target: String(state.target) });
        dispatch(state);
      }
      if ((!state.primary || !state.spare) && !state.retry) {
        state.retry = setTimeout(() => {
          state.retry = null;
          state.primary ??= spawnWorker(state);
          state.spare ??= spawnWorker(state);
          dispatch(state);
        }, RESTART_DELAY_MS);
        state.retry.unref();
      }
    });
    receive().catch((error) => {
      diagnostic = error.message;
      stop();
    });
    return worker;
  }

  function openAudio(request, target) {
    const state = warm(target);
    const output = new PassThrough({ highWaterMark: 8192 });
    const job = { output, request };
    state.queue.push(job);
    output.once('close', () => {
      const index = state.queue.indexOf(job);
      if (index >= 0) state.queue.splice(index, 1);
      const worker = state.primary;
      if (worker?.job !== job) return;
      worker.job = null;
      worker.stop();
      if (!state.spare) return;
      state.primary = state.spare;
      state.spare = null;
      dispatch(state);
      state.spare = spawnWorker(state);
    });
    dispatch(state);
    return output;
  }

  process.once('exit', () => {
    for (const target of destinations.keys()) dispose(target);
  });
  return { warm, dispose, openAudio };
}

module.exports = { createWorker, wavHeader };
