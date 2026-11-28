const { spawn } = require('child_process');
const { PassThrough } = require('stream');
const logger = require('../../../../globals/logger').child('chromegtts');

let worker;
let active;
const queue = [];

function dispatch() {
  if (!worker || active) return;
  while (queue.length) {
    const job = queue.shift();
    if (job.output.destroyed) continue;
    active = job;
    worker.stdin.write(JSON.stringify(job.request) + '\n');
    return;
  }
}

async function readWorker(proc) {
  proc.stdout.setEncoding('utf8');
  let pending = '';
  for await (const chunk of proc.stdout) {
    pending += chunk;
    let newline;
    while ((newline = pending.indexOf('\n')) !== -1) {
      const message = JSON.parse(pending.slice(0, newline));
      pending = pending.slice(newline + 1);
      const job = active;
      if (!job) throw new Error('Unexpected Chrome TTS response');
      if (message.audio && !job.output.destroyed) {
        // Wait for consumption when the target applies backpressure.
        await new Promise((resolve) => job.output.write(Buffer.from(message.audio, 'base64'), resolve));
      }
      if (message.done || message.error) {
        active = null;
        if (message.error) job.output.destroy(new Error(message.error));
        else job.output.end();
        dispatch();
      }
    }
  }
}

function warm() {
  if (worker) return;
  const proc = spawn('/usr/local/lib/roverd/tts/chromegtts/chromegtts-wav', ['--worker'], {
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  worker = proc;
  const stop = () => proc.kill();
  process.once('exit', stop);
  let stderr = '';
  proc.stderr.on('data', (data) => { stderr = (stderr + data).slice(-4000); });
  proc.on('error', (err) => { stderr = err.message; });
  proc.stdin.on('error', () => proc.kill());
  proc.on('close', (code) => {
    process.off('exit', stop);
    const error = new Error(`Chrome TTS worker exited (${code}): ${stderr.trim()}`);
    worker = null;
    if (active) active.output.destroy(error);
    active = null;
    for (const job of queue.splice(0)) job.output.destroy(error);
    logger.warn(error.message);
  });
  readWorker(proc).catch((err) => {
    stderr = err.message;
    proc.kill();
  });
}

module.exports = {
  id: 'chromegtts', label: 'Google speech', aliases: ['chromegtts', 'googletts', 'gtts', 'google'],
  options: [
    { id: 'voice', label: 'Voice', type: 'select', values: ['sfg', 'iob', 'iog', 'iol', 'iom', 'tpc', 'tpd', 'tpf'], default: 'tpf' },
    { id: 'pitch', label: 'Pitch', type: 'number', min: 0.5, max: 2, step: 0.25, default: 1 },
    { id: 'speed', label: 'Speed', type: 'number', min: 0.5, max: 2, step: 0.25, default: 1 },
  ],
  warm,
  openAudio({ text, options = {} }) {
    const output = new PassThrough({ highWaterMark: 8192 });
    warm();
    queue.push({ output, request: {
      text, voice: options.voice || 'tpf', pitch: options.pitch ?? 1, speed: options.speed ?? 1,
    } });
    output.once('close', () => {
      const index = queue.findIndex((job) => job.output === output);
      if (index !== -1) queue.splice(index, 1);
    });
    dispatch();
    return output;
  },
};
