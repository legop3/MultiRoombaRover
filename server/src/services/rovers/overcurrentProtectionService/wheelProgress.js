// Decides from recent encoder movement whether a wheel is turning, slipping or stalled.
const config = require('./config');
const { clampUnit } = require('./numbers');

function resetWheelProgressWindow(motor, commandSign) {
  motor.progressSamples = [];
  motor.windowCommandSign = commandSign;
  motor.progressRatio = null;
  motor.classification = 'unknown';
  motor.stallFactor = 0;
}

function appendWheelProgressSample(motor, sample) {
  motor.progressSamples.push(sample);
  let windowSec = motor.progressSamples.reduce((total, entry) => total + entry.deltaSec, 0);

  /*
    Keep an actual rolling time window rather than periodically clearing a
    bucket. If the oldest sample crosses the boundary, retain only its
    proportional tail so classification does not depend on sensor cadence.
  */
  while (motor.progressSamples.length && windowSec > config.wheelProgressWindowSec) {
    const excessSec = windowSec - config.wheelProgressWindowSec;
    const oldest = motor.progressSamples[0];
    if (oldest.deltaSec <= excessSec) {
      motor.progressSamples.shift();
      windowSec -= oldest.deltaSec;
      continue;
    }
    const retainedFraction = (oldest.deltaSec - excessSec) / oldest.deltaSec;
    oldest.deltaSec -= excessSec;
    oldest.expectedDistance *= retainedFraction;
    oldest.alignedDistance *= retainedFraction;
    windowSec = config.wheelProgressWindowSec;
  }
  return windowSec;
}

function classifyWheelProgress(motor, windowSec) {
  if (windowSec < config.wheelProgressWindowSec * 0.9) return;
  const totals = motor.progressSamples.reduce(
    (result, sample) => ({
      expectedDistance: result.expectedDistance + sample.expectedDistance,
      alignedDistance: result.alignedDistance + sample.alignedDistance,
    }),
    { expectedDistance: 0, alignedDistance: 0 },
  );
  if (totals.expectedDistance <= 0) return;

  /*
    Signed, command-aligned distance lets forward/backward encoder wobble
    cancel over the window. The fixed noise floor then removes small residual
    bias from gearbox lash or a wheel module rocking without real travel.
  */
  const averageExpectedSpeed = totals.expectedDistance / windowSec;
  const averageAlignedSpeed = totals.alignedDistance / windowSec;
  const usefulProgressSpeed = Math.max(0, averageAlignedSpeed - config.encoderNoiseFloorMmPerSec);
  const progressRatio = clampUnit(usefulProgressSpeed / averageExpectedSpeed);
  const ratioRange = Math.max(0.0001, config.movingProgressRatio - config.fullStallProgressRatio);
  const stallFactor = clampUnit((config.movingProgressRatio - progressRatio) / ratioRange);

  motor.progressRatio = progressRatio;
  motor.stallFactor = stallFactor;
  motor.classification = progressRatio <= config.fullStallProgressRatio
    ? 'stalled'
    : progressRatio >= config.movingProgressRatio
      ? 'moving'
      : 'partial';
}

module.exports = { resetWheelProgressWindow, appendWheelProgressSample, classifyWheelProgress };
