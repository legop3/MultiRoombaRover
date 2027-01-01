// Tracks how stressed each motor is and how much of its command it may still get.
const config = require('./config');
const { clampUnit, finiteNumber } = require('./numbers');
const { resetWheelProgressWindow, appendWheelProgressSample, classifyWheelProgress } = require('./wheelProgress');

function createMotorState() {
  return {
    overcurrent: false,
    commandedSpeed: 0,
    measuredSpeed: null,
    currentMa: null,
    stallFactor: 0,
    progressRatio: null,
    classification: 'unknown',
    progressSamples: [],
    windowCommandSign: 0,
    clearSec: 0,
    stress: 0,
    cap: 1,
  };
}

function calculateCap(stress) {
  /*
    The grace region absorbs short mechanical events such as initial wheel
    acceleration and direction changes. Above it, the remaining stress range
    maps linearly to output so the cap reaches exactly zero at hard-stop
    stress instead of leaving a small command applied to a stalled motor.
  */
  const grace = clampUnit(config.stressGrace);
  if (stress <= grace) return 1;
  const usableRange = Math.max(0.0001, 1 - grace);
  return clampUnit(1 - (stress - grace) / usableRange);
}

function updateWheelMotor(motor, { overcurrent, command, intent, measured, currentMa, deltaSec }) {
  const commandNumber = finiteNumber(command);
  const commandMagnitude = Math.abs(commandNumber);
  const commandSign = Math.sign(commandNumber);
  const intentMagnitude = Math.abs(finiteNumber(intent));
  // Null is intentionally checked before Number conversion because
  // Number(null) is zero, which would falsely turn missing telemetry into a
  // perfectly stalled wheel.
  const measuredNumber = measured == null ? null : Number(measured);
  const measuredValid = Number.isFinite(measuredNumber);
  const usefulIntent = intentMagnitude >= config.minimumUsefulWheelIntent;

  motor.overcurrent = Boolean(overcurrent);
  motor.commandedSpeed = commandNumber;
  motor.measuredSpeed = measuredValid ? measuredNumber : null;
  motor.currentMa = Number.isFinite(Number(currentMa)) ? Number(currentMa) : null;
  motor.clearSec = motor.overcurrent ? 0 : motor.clearSec + deltaSec;

  // Low commands and missing telemetry are real overcurrent events, but
  // neither supplies enough evidence to label the wheel mechanically stalled.
  // Raw operator intent decides whether the classifier remains meaningful;
  // the progressively smaller applied output must not erase an already
  // confirmed stall merely because protection itself reduced it below the
  // normal command threshold.
  const canClassify = motor.overcurrent && usefulIntent && commandMagnitude > 0 && measuredValid;
  // Samples from opposite requested directions cannot share a progress
  // window because their aligned distances describe different motion.
  if (!canClassify || motor.windowCommandSign !== commandSign) resetWheelProgressWindow(motor, commandSign);
  if (canClassify && deltaSec > 0) {
    const windowSec = appendWheelProgressSample(motor, {
      deltaSec,
      expectedDistance: commandMagnitude * deltaSec,
      alignedDistance: measuredNumber * commandSign * deltaSec,
    });
    classifyWheelProgress(motor, windowSec);
  }

  const riseRate = config.movingOrUnknownRatePerSec
    + (config.fullStallRatePerSec - config.movingOrUnknownRatePerSec) * motor.stallFactor;
  const recoveryAllowed = !motor.overcurrent && motor.clearSec >= config.wheelRecoveryDelaySec;
  motor.stress = clampUnit(
    motor.stress
      + (motor.overcurrent
        ? riseRate * deltaSec
        : recoveryAllowed
          ? -config.wheelRecoveryRatePerSec * deltaSec
          : 0),
  );
  motor.cap = calculateCap(motor.stress);
}

function updateBrushMotor(motor, { overcurrent, command, currentMa, deltaSec }) {
  motor.overcurrent = Boolean(overcurrent);
  motor.commandedSpeed = finiteNumber(command);
  motor.measuredSpeed = null;
  motor.currentMa = Number.isFinite(Number(currentMa)) ? Number(currentMa) : null;
  motor.stallFactor = 0;
  motor.stress = clampUnit(
    motor.stress
      + (motor.overcurrent
        ? config.brushOvercurrentRatePerSec * deltaSec
        : -config.brushRecoveryRatePerSec * deltaSec),
  );
  motor.cap = calculateCap(motor.stress);
}

module.exports = { createMotorState, updateWheelMotor, updateBrushMotor };
