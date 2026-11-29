const { PassThrough, Readable, pipeline } = require('stream');
const { wavHeader } = require('../../pcmWorker');

const rate = 22254;
const header = wavHeader(rate);

async function* pcmChunks(stream) {
  let skip = header.length;
  for await (const chunk of stream) {
    const offset = Math.min(chunk.length, skip);
    skip -= offset;
    if (offset < chunk.length) yield chunk.subarray(offset);
  }
}

async function* mix(ralph, zarvox) {
  const inputs = [pcmChunks(ralph), pcmChunks(zarvox)];
  const done = [false, false];
  const chunks = [Buffer.alloc(0), Buffer.alloc(0)];
  try {
    yield header;
    while (true) {
      await Promise.all(inputs.map(async (input, index) => {
        if (done[index] || chunks[index].length) return;
        const next = await input.next();
        if (next.done) done[index] = true;
        else chunks[index] = next.value;
      }));
      if (done.every(Boolean)) return;
      const bytes = done[0] ? chunks[1].length
        : done[1] ? chunks[0].length : Math.min(chunks[0].length, chunks[1].length);
      const output = Buffer.allocUnsafe(bytes);
      for (let offset = 0; offset < bytes; offset += 2) {
        const main = done[0] ? 0 : chunks[0].readInt16LE(offset);
        const layer = done[1] ? 0 : chunks[1].readInt16LE(offset);
        output.writeInt16LE(Math.round(main * 0.78 + layer * 0.22), offset);
      }
      for (let i = 0; i < chunks.length; i++) chunks[i] = chunks[i].subarray(bytes);
      yield output;
    }
  } finally {
    ralph.destroy();
    zarvox.destroy();
  }
}

function blend(ralph, zarvox) {
  const output = new PassThrough({ highWaterMark: 8192 });
  const fail = (error) => output.destroy(error);
  ralph.on('error', fail);
  zarvox.on('error', fail);
  output.once('close', () => {
    ralph.destroy();
    zarvox.destroy();
  });
  pipeline(Readable.from(mix(ralph, zarvox), { objectMode: false }), output, () => {});
  return output;
}

module.exports = { blend };
