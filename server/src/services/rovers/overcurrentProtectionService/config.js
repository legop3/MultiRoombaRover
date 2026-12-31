// How quickly motor stress builds up and recovers, and what counts as a stall.
const config = Object.freeze({
  minimumUsefulWheelIntent: 75,
  stressGrace: 0.25,
  wheelProgressWindowSec: 0.4,
  encoderNoiseFloorMmPerSec: 15,
  fullStallProgressRatio: 0.1,
  movingProgressRatio: 0.6,
  movingOrUnknownRatePerSec: 0.2,
  fullStallRatePerSec: 0.6,
  wheelRecoveryDelaySec: 0.75,
  wheelRecoveryRatePerSec: 0.4,
  brushOvercurrentRatePerSec: 1,
  brushRecoveryRatePerSec: 0.75,
  clearBeforeUnlockSec: 0.75,
  outputRateMs: 250,
  maxTelemetryDeltaSec: 0.5,
});

module.exports = config;
