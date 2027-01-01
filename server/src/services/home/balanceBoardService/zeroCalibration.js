// Balance Board Zero Calibration
// Purpose: Averages ten seconds of an undisturbed board into the baseline subtracted from every weight.
const { CORNER_KEYS } = require('./weights');

const SAMPLE_COUNT = 10;
const SAMPLE_INTERVAL_MS = 1000;
const MAX_SAMPLE_AGE_MS = 1500;
const MAX_COMBINED_RANGE_KG = 0.5;

function createZeroCalibration({ readCorners, onProgress, onFailed, onFinished }) {
  let timer = null;
  let samples = [];
  let progress;
  setProgress(false);

  function setProgress(active, samplesCollected = 0, error = '') {
    progress = { active, samplesCollected, totalSamples: SAMPLE_COUNT, error };
  }

  function freshCorners() {
    const reading = readCorners();
    return reading && Date.now() - reading.at <= MAX_SAMPLE_AGE_MS ? reading.corners : null;
  }

  function reset() {
    clearInterval(timer);
    timer = null;
    samples = [];
    setProgress(false);
  }

  function fail(error) {
    reset();
    setProgress(false, 0, error);
    onProgress();
    onFailed(error);
  }

  function finish() {
    // A single average could hide movement that returns to its starting point.
    // Sum every corner's complete ten-second range before accepting the result so
    // distributed movement cannot hide below four independent thresholds.
    const combinedRange = CORNER_KEYS.reduce((totalRange, key) => {
      const values = samples.map((sample) => sample[key]);
      return totalRange + Math.max(...values) - Math.min(...values);
    }, 0);
    if (combinedRange > MAX_COMBINED_RANGE_KG) {
      fail('Load moved during the ten-second calibration.');
      return;
    }

    // Retain three decimals so averaging ten centi-kilogram samples does not throw
    // away useful sub-centi-kilogram precision in the persisted baseline.
    const baseline = Object.fromEntries(CORNER_KEYS.map((key) => {
      const average = samples.reduce((sum, sample) => sum + sample[key], 0) / samples.length;
      return [key, Math.round(average * 1000) / 1000];
    }));
    reset();
    setProgress(false, SAMPLE_COUNT);
    onFinished(baseline);
    onProgress();
  }

  function takeSample() {
    const corners = freshCorners();
    if (!corners) {
      fail('Live Balance Board data stopped during calibration.');
      return;
    }
    samples.push({ ...corners });
    setProgress(true, samples.length);
    onProgress();
    if (samples.length >= SAMPLE_COUNT) finish();
  }

  function start() {
    if (progress.active) throw new Error('Balance Board zero calibration is already running');
    if (!freshCorners()) throw new Error('The Balance Board must be connected and sending weight data');
    setProgress(true);
    onProgress();
    // Delaying the first sample by one interval makes this a real ten-second
    // calibration rather than ten rapid reads followed by nine seconds of UI.
    timer = setInterval(takeSample, SAMPLE_INTERVAL_MS);
  }

  return {
    get progress() { return progress; },
    start,
    reset,
    abort: (error) => { if (progress.active) fail(error); },
  };
}

module.exports = { createZeroCalibration };
