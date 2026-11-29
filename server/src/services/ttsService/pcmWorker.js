const { spawn } = require('child_process');
const { PassThrough } = require('stream');
const logger = require('../../globals/logger');

function wavHeader(rate) {
  const header = Buffer.from('52494646ffffffff57415645666d7420100000000100010000000000000000000200100064617461ffffffff', 'hex');
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  return header;
}

function createWorker(name, binary, args) {
  let proc;
  let current;
  const queue = [];

  function dispatch() {
    if (!proc || current || proc.stdin.destroyed) return;
    current = queue.shift();
    if (current) proc.stdin.write(JSON.stringify(current.request) + '\n');
  }

  async function receive(child) {
    let pending = '';
    child.stdout.setEncoding('utf8');
    for await (const chunk of child.stdout) {
      pending += chunk;
      let newline;
      while ((newline = pending.indexOf('\n')) >= 0) {
        const message = JSON.parse(pending.slice(0, newline));
        pending = pending.slice(newline + 1);
        if (!current) throw new Error(`${name} sent an unexpected response`);
        const { output } = current;
        if (message.type === 'done' || message.type === 'error') {
          current = null;
          if (message.type === 'error') output.destroy(new Error(message.error));
          else output.end();
          dispatch();
        } else if (!output.destroyed && message.type === 'format') {
          if (message.channels !== 1 || ![8, 16].includes(message.bits)) {
            output.destroy(new Error(`${name} returned an unsupported sample format`));
            continue;
          }
          current.bits = message.bits;
          output.write(wavHeader(message.sampleRate));
        } else if (!output.destroyed && message.type === 'audio') {
          let audio = Buffer.from(message.data, 'base64');
          if (current.bits === 8) {
            const pcm = Buffer.allocUnsafe(audio.length * 2);
            for (let index = 0; index < audio.length; index++) {
              pcm.writeInt16LE((audio[index] - 128) << 8, index * 2);
            }
            audio = pcm;
          }
          await new Promise((resolve) => output.write(audio, resolve));
        }
      }
    }
  }

  function warm() {
    if (proc) return;
    const child = spawn(binary, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    proc = child;
    let diagnostic = '';
    const stop = () => child.kill();
    process.once('exit', stop);
    child.stderr.on('data', (data) => { diagnostic = (diagnostic + data).slice(-2000); });
    child.on('error', (error) => { diagnostic = error.message; });
    child.stdin.on('error', stop);
    child.on('close', (code) => {
      process.off('exit', stop);
      proc = null;
      const failure = new Error(`${name} worker exited (${code}): ${diagnostic.trim()}`);
      current?.output.destroy(failure);
      current = null;
      for (const job of queue.splice(0)) job.output.destroy(failure);
      logger.child(name).warn(failure.message);
    });
    receive(child).catch((error) => {
      diagnostic = error.message;
      stop();
    });
  }

  function openAudio(request) {
    const output = new PassThrough({ highWaterMark: 8192 });
    const job = { output, request };
    warm();
    queue.push(job);
    output.on('close', () => {
      const index = queue.indexOf(job);
      if (index >= 0) queue.splice(index, 1);
      // The protocol lacks per-request cancellation. Drain discarded audio
      // through the terminal response before sending the next request.
    });
    dispatch();
    return output;
  }

  return { warm, openAudio };
}

module.exports = { createWorker, wavHeader };
