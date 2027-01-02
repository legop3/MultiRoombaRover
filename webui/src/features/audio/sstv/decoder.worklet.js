// Robot 36 SSTV Decoder
// Purpose: Watches live audio for a Robot 36 header, then paints the picture as it is heard.
// The sweep runs on its own timing. Sync pulses only move it back to the left edge.
// Scope: Runs on the audio thread. Loaded by URL, so this file cannot import other modules.

const WIDTH = 320;
const HEIGHT = 240;
const ROBOT_36_CODE = 8;
// Smallest part of the sound that header tones must make up. Noise alone stays near 0.015.
const HEADER_SHARE = 0.08;
// A sync pulse near its expected time can be faint. Elsewhere it must be unmistakable.
const NEAR_SYNC_SHARE = 0.4;
const CLEAR_SYNC_SHARE = 0.75;

// Frequencies in Hz.
const CENTER = 1900;
const SYNC = 1200;
const BIT_ONE = 1100;
const BIT_ZERO = 1300;
const BLACK = 1500;
const HZ_PER_LEVEL = 800 / 255;

// Times in milliseconds.
const BIT = 30;
const SYNC_PULSE = 9;
const LUMA_START = 12;
const LUMA_LENGTH = 88;
const SEPARATOR_START = 100;
const SEPARATOR_LENGTH = 4.5;
const CHROMA_START = 106;
const CHROMA_LENGTH = 44;
const LINE = 150;

const FILTER_TAPS = 63;
const FILTER_CUTOFF = 1100;
// Holds well over a second at the reduced rate, more than any lookback needs.
const HISTORY = 1 << 15;
const MASK = HISTORY - 1;
const PAINT_INTERVAL = 30;
// Half the width of each pixel's pitch reading, in filtered samples.
const REACH = 2;

class Decoder {
  constructor(inputRate, emit) {
    this.emit = emit;
    this.decimation = Math.max(1, Math.round(inputRate / 12000));
    this.rate = inputRate / this.decimation;
    this.perMs = this.rate / 1000;
    const step = (2 * Math.PI * CENTER) / inputRate;
    this.stepCos = Math.cos(step);
    this.stepSin = Math.sin(step);
    this.oscCos = 1;
    this.oscSin = 0;
    this.taps = Float64Array.from({ length: FILTER_TAPS }, (_, i) => {
      const x = i - (FILTER_TAPS - 1) / 2;
      const cutoff = (2 * FILTER_CUTOFF) / inputRate;
      const sinc = x === 0 ? cutoff : Math.sin(Math.PI * cutoff * x) / (Math.PI * x);
      return sinc * (0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FILTER_TAPS - 1)));
    });
    this.inputRe = new Float64Array(FILTER_TAPS);
    this.inputIm = new Float64Array(FILTER_TAPS);
    this.inputIndex = 0;
    this.untilOutput = this.decimation;
    this.lastRe = 0;
    this.lastIm = 0;
    // Running totals make the average frequency of any time range two lookups.
    this.totalRe = new Float64Array(HISTORY);
    this.totalIm = new Float64Array(HISTORY);
    this.totalPower = new Float64Array(HISTORY);
    // Running totals for each header tone show how much of it any time range holds.
    this.tones = new Map([CENTER, SYNC, BIT_ONE, BIT_ZERO].map((frequency) => {
      const step = (2 * Math.PI * (frequency - CENTER)) / this.rate;
      return [frequency, {
        stepCos: Math.cos(step),
        stepSin: Math.sin(step),
        cos: 1,
        sin: 0,
        re: new Float64Array(HISTORY),
        im: new Float64Array(HISTORY),
      }];
    }));
    this.toneList = [...this.tones.values()];
    this.count = 0;
    this.headerHop = Math.round(this.perMs);
    this.header = null;
    this.nextHeaderAt = 0;
    this.image = null;
  }

  push(channels) {
    const { taps, inputRe, inputIm, stepCos, stepSin } = this;
    // Rotating the oscillator avoids a sine and cosine per sample. Rescale it
    // each block so rounding cannot change its size.
    const size = Math.hypot(this.oscCos, this.oscSin);
    let cos = this.oscCos / size;
    let sin = this.oscSin / size;
    const left = channels[0];
    const right = channels[1] ?? left;
    for (let n = 0; n < left.length; n++) {
      // Shift 1900 Hz to zero so the phase change per sample gives the frequency.
      const sample = left[n] + right[n];
      inputRe[this.inputIndex] = sample * cos;
      inputIm[this.inputIndex] = -sample * sin;
      if (++this.inputIndex === FILTER_TAPS) this.inputIndex = 0;
      const nextCos = cos * stepCos - sin * stepSin;
      sin = sin * stepCos + cos * stepSin;
      cos = nextCos;
      if (--this.untilOutput) continue;
      this.untilOutput = this.decimation;

      // Filter only the samples that are kept.
      let re = 0;
      let im = 0;
      let index = this.inputIndex;
      for (let i = 0; i < FILTER_TAPS; i++) {
        re += taps[i] * inputRe[index];
        im += taps[i] * inputIm[index];
        if (++index === FILTER_TAPS) index = 0;
      }
      this.addFiltered(re, im);
    }
    this.oscCos = cos;
    this.oscSin = sin;
  }

  addFiltered(re, im) {
    const from = this.count & MASK;
    this.count += 1;
    const to = this.count & MASK;
    // Loud samples count for more, which suppresses noise between tones.
    this.totalRe[to] = this.totalRe[from] + re * this.lastRe + im * this.lastIm;
    this.totalIm[to] = this.totalIm[from] + im * this.lastRe - re * this.lastIm;
    this.totalPower[to] = this.totalPower[from] + re * re + im * im;
    for (const tone of this.toneList) {
      const { cos, sin, stepCos, stepSin } = tone;
      tone.re[to] = tone.re[from] + re * cos + im * sin;
      tone.im[to] = tone.im[from] + im * cos - re * sin;
      const nextCos = cos * stepCos - sin * stepSin;
      const nextSin = sin * stepCos + cos * stepSin;
      // Keep the length at one as rounding errors build up.
      const scale = (3 - nextCos * nextCos - nextSin * nextSin) / 2;
      tone.cos = nextCos * scale;
      tone.sin = nextSin * scale;
    }
    this.lastRe = re;
    this.lastIm = im;

    if (this.count % this.headerHop === 0) this.findHeader();
    if (this.image) this.findSync();
    if (this.image) this.sweep();
  }

  frequency(from, to) {
    const a = Math.round(from) & MASK;
    const b = Math.round(to) & MASK;
    const angle = Math.atan2(this.totalIm[b] - this.totalIm[a], this.totalRe[b] - this.totalRe[a]);
    return CENTER + (angle * this.rate) / (2 * Math.PI);
  }

  power(from, to) {
    return (this.totalPower[Math.round(to) & MASK] - this.totalPower[Math.round(from) & MASK]) / (to - from);
  }

  // How much of the sound in a time range is one tone, from 0 to 1.
  toneShare(frequency, from, to) {
    const { re, im } = this.tones.get(frequency);
    const a = Math.round(from) & MASK;
    const b = Math.round(to) & MASK;
    const total = (this.totalPower[b] - this.totalPower[a]) * (to - from);
    return total > 0 ? ((re[b] - re[a]) ** 2 + (im[b] - im[a]) ** 2) / total : 0;
  }

  // Compares tones instead of measuring pitch, because noise pulls a measured
  // pitch toward the middle of the band. Returns 0 if this is not a header.
  scoreHeader(start) {
    const bit = BIT * this.perMs;
    let leader = 0;
    for (let i = 1; i <= 8; i++) leader += this.toneShare(CENTER, start - i * bit, start - (i - 1) * bit) / 8;
    if (leader < HEADER_SHARE) return 0;
    let score = 0;
    let code = 0;
    let ones = 0;
    for (let i = 0; i < 10; i++) {
      const from = start + i * bit;
      const one = this.toneShare(BIT_ONE, from, from + bit);
      const zero = this.toneShare(BIT_ZERO, from, from + bit);
      if (i === 0 || i === 9) {
        const sync = this.toneShare(SYNC, from, from + bit);
        if (sync < Math.max(one, zero, this.toneShare(CENTER, from, from + bit))) return 0;
        score += sync / 10;
      } else {
        score += Math.max(one, zero) / 10;
        if (one > zero) {
          ones += 1;
          if (i < 8) code |= 1 << (i - 1);
        }
      }
    }
    return score >= HEADER_SHARE && code === ROBOT_36_CODE && ones % 2 === 0 ? score : 0;
  }

  findHeader() {
    const start = this.count - 10 * BIT * this.perMs;
    if (start < 300 * this.perMs || this.count < this.nextHeaderAt) return;
    const score = this.scoreHeader(start);
    if (score > (this.header?.score ?? 0)) this.header = { score, end: this.count };
    // Nearby positions also match, so wait until the best one has passed.
    if (!this.header || this.count - this.header.end < 10 * this.perMs) return;
    const end = this.findHeaderEnd(this.header.end);
    this.header = null;
    // The end of this header still matches weakly. Do not report it twice.
    this.nextHeaderAt = this.count + 10 * BIT * this.perMs;
    // A new header also replaces a picture that was cut off and sent again.
    this.image = {
      headerEnd: end,
      lineStart: end,
      line: 0,
      lumaX: 0,
      chromaX: 0,
      luma: new Float32Array(WIDTH * HEIGHT),
      red: new Float32Array(WIDTH).fill(128),
      blue: new Float32Array(WIDTH).fill(128),
      pixels: new Uint8ClampedArray(WIDTH * HEIGHT * 4),
      paintedAt: this.count,
      level: this.power(end - 10 * BIT * this.perMs, end),
      linesSinceSync: 0,
      pulse: null,
    };
    this.emit({ type: 'start' });
  }

  // Time the header from the edge between its leader and first bit. The picture can then line up even if no sync pulse is ever heard.
  findHeaderEnd(estimate) {
    const length = 10 * BIT * this.perMs;
    const reach = Math.round(15 * this.perMs);
    const span = 25 * this.perMs;
    let strongest = 0;
    let best = estimate;
    for (let offset = -reach; offset <= reach; offset++) {
      const edge = estimate - length + offset;
      const match = this.toneShare(CENTER, edge - span, edge) + this.toneShare(SYNC, edge, edge + span);
      if (match > strongest) {
        strongest = match;
        best = edge + length;
      }
    }
    return best;
  }

  findSync() {
    const { image, perMs } = this;
    const length = SYNC_PULSE * perMs;
    const share = this.toneShare(SYNC, this.count - length, this.count);
    const fromLine = (this.count - length - image.lineStart) / perMs;
    const isNear = Math.abs(fromLine - Math.round(fromLine / LINE) * LINE) < 5;
    if (share < (isNear ? NEAR_SYNC_SHARE : CLEAR_SYNC_SHARE)) {
      // The pulse has passed. Its highest point is where the window fit it exactly.
      if (image.pulse && !image.pulse.used) this.alignTo(image.pulse.at - length);
      image.pulse = null;
      return;
    }
    if (!image.pulse || share > image.pulse.share) {
      image.pulse = { share, at: this.count, used: image.pulse?.used ?? false };
    } else if (!image.pulse.used && this.count - image.pulse.at > 2 * perMs) {
      // Align before the brightness starts, 3 ms after the pulse ends.
      image.pulse.used = true;
      this.alignTo(image.pulse.at - length);
    }
  }

  alignTo(pulseStart) {
    const { image, perMs } = this;
    // The header ends on the sync frequency, so the first pulse has no clear start.
    if (pulseStart < image.headerEnd + BIT * perMs) return;
    const lines = Math.round((pulseStart - image.lineStart) / (LINE * perMs));
    for (let i = 0; i < lines; i++) {
      this.nextLine();
      if (!this.image) return;
    }
    image.lineStart = pulseStart;
    image.lumaX = 0;
    image.chromaX = 0;
    image.linesSinceSync = 0;
  }

  // Reads the level of every pixel heard so far in one part of the line.
  readPixels(x, start, length, paint) {
    const from = this.image.lineStart + start * this.perMs;
    const to = from + length * this.perMs;
    const pixel = (to - from) / WIDTH;
    // The input filter smears tones together slightly. Keep clear of the
    // neighboring tones so they do not tint the edges.
    const margin = REACH + 3;
    let next = x;
    while (next < WIDTH) {
      const middle = Math.min(to - margin, Math.max(from + margin, from + (next + 0.5) * pixel));
      if (middle + REACH > this.count) break;
      paint(next, (this.frequency(middle - REACH, middle + REACH) - BLACK) / HZ_PER_LEVEL);
      next += 1;
    }
    return next;
  }

  sweep() {
    const { image, perMs } = this;
    const { line } = image;
    image.lumaX = this.readPixels(image.lumaX, LUMA_START, LUMA_LENGTH, (x, level) => {
      image.luma[line * WIDTH + x] = level;
      // Until this line's color arrives, the color above it is a close match.
      this.paintPixel(line, x);
    });
    if (this.count >= image.lineStart + CHROMA_START * perMs) {
      // The separator tone names the color, so a skipped line cannot swap them.
      const separator = image.lineStart + SEPARATOR_START * perMs;
      const isBlue = this.frequency(separator + perMs, separator + (SEPARATOR_LENGTH - 0.5) * perMs) > CENTER;
      const color = isBlue ? image.blue : image.red;
      image.chromaX = this.readPixels(image.chromaX, CHROMA_START, CHROMA_LENGTH, (x, level) => {
        color[x] = level;
        this.paintPixel(line, x);
        // Two lines share their color, and the second one completes it.
        if (isBlue && line > 0) this.paintPixel(line - 1, x);
      });
    }
    if (this.count >= image.lineStart + LINE * perMs + REACH) this.nextLine();
    else if (this.count - image.paintedAt >= PAINT_INTERVAL * perMs) this.sendRows();
  }

  paintPixel(row, x) {
    const { luma, red, blue, pixels } = this.image;
    const y = 1.164 * (luma[row * WIDTH + x] - 16);
    const r = red[x] - 128;
    const b = blue[x] - 128;
    const offset = (row * WIDTH + x) * 4;
    pixels[offset] = y + 1.596 * r;
    pixels[offset + 1] = y - 0.813 * r - 0.392 * b;
    pixels[offset + 2] = y + 2.017 * b;
    pixels[offset + 3] = 255;
  }

  sendRows() {
    const { image } = this;
    const y = Math.max(0, image.line - 1);
    const pixels = image.pixels.slice(y * WIDTH * 4, (image.line + 1) * WIDTH * 4);
    image.paintedAt = this.count;
    this.emit({ type: 'rows', y, pixels }, [pixels.buffer]);
  }

  nextLine() {
    const { image, perMs } = this;
    this.sendRows();
    const lineEnd = image.lineStart + LINE * perMs;
    // Missing pulses alone never end the picture. The sound must also be gone.
    const silent = this.power(image.lineStart, Math.min(lineEnd, this.count)) < image.level * 0.1;
    image.linesSinceSync += 1;
    image.line += 1;
    image.lineStart = lineEnd;
    image.lumaX = 0;
    image.chromaX = 0;
    const complete = image.line === HEIGHT;
    if (complete || (silent && image.linesSinceSync > 10)) {
      this.image = null;
      this.emit({ type: 'end', complete });
    }
  }
}

registerProcessor('sstv-decoder', class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.decoder = new Decoder(sampleRate, (message, transfer) => this.port.postMessage(message, transfer));
    this.active = true;
    this.port.onmessage = () => { this.active = false; };
  }

  process([channels]) {
    if (channels.length) this.decoder.push(channels);
    return this.active;
  }
});
