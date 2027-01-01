// Limits or stops motors that keep drawing too much current, by combining what the
// driver asked for with what the sensors report.

const logger = require('../../../globals/logger').child('overcurrentProtectionService');
const config = require('./config');
const { finiteNumber } = require('./numbers');
const { createMotorState, updateWheelMotor, updateBrushMotor } = require('./motors');

const MOTOR_KEYS = Object.freeze(['leftWheel', 'rightWheel', 'mainBrush', 'sideBrush']);

function createRoverState() {
  return {
    bypassed: false,
    lastTelemetryAt: 0,
    driveIntent: { left: 0, right: 0 },
    auxIntent: { main: 0, side: 0, vacuum: 0 },
    driveBlocked: false,
    neutralSeen: false,
    driveClearSec: 0,
    stopReason: null,
    lastDriveOutputAt: 0,
    lastAuxOutputAt: 0,
    lastDriveOutput: { left: 0, right: 0 },
    lastAuxOutput: { main: 0, side: 0, vacuum: 0 },
    motors: {
      leftWheel: createMotorState(),
      rightWheel: createMotorState(),
      mainBrush: createMotorState(),
      sideBrush: createMotorState(),
    },
  };
}

const states = new Map();
let commandIssuer = null;

function getState(roverId) {
  const key = String(roverId || '');
  if (!states.has(key)) states.set(key, createRoverState());
  return states.get(key);
}

function resetProtectionState(state, bypassed) {
  /*
    An administrator bypass is a change of authority, not merely a cap of
    one. Clearing accumulated stress here prevents a previous user's event
    from unexpectedly affecting the first command after authority changes.
    Both command intents are cleared before the caller records the new command
    so telemetry cannot apply a previous operator's held drive or brush value
    after authority changes.
  */
  Object.assign(state, createRoverState(), { bypassed });
}

function configureCommandIssuer(nextIssuer) {
  commandIssuer = nextIssuer;
}

function releaseDriveBlock(state) {
  state.driveBlocked = false;
  state.stopReason = null;
}

function getDriveCap(state) {
  return Math.min(state.motors.leftWheel.cap, state.motors.rightWheel.cap);
}

function scaleDrive(state) {
  if (state.bypassed) return { ...state.driveIntent };
  if (state.driveBlocked) return { left: 0, right: 0 };
  const cap = getDriveCap(state);
  return {
    left: Math.round(state.driveIntent.left * cap),
    right: Math.round(state.driveIntent.right * cap),
  };
}

function scaleAux(state) {
  if (state.bypassed) return { ...state.auxIntent };
  return {
    main: Math.round(state.auxIntent.main * state.motors.mainBrush.cap),
    side: Math.round(state.auxIntent.side * state.motors.sideBrush.cap),
    // Create 2/Roomba 600 does not expose a vacuum overcurrent bit, so this
    // service must not imply that it can measure or limit vacuum motor stress.
    vacuum: Math.round(state.auxIntent.vacuum),
  };
}

function hasDriveIntent(state) {
  return Boolean(state.driveIntent.left || state.driveIntent.right);
}

function hasAuxIntent(state) {
  return Boolean(state.auxIntent.main || state.auxIntent.side || state.auxIntent.vacuum);
}

function driveOutputsEqual(left, right) {
  return left.left === right.left && left.right === right.right;
}

function auxOutputsEqual(left, right) {
  return left.main === right.main && left.side === right.side && left.vacuum === right.vacuum;
}

function issueAdjustedCommand(roverId, payload) {
  if (!commandIssuer) return false;
  try {
    /*
      The injected issuer is the raw server-to-roverd transport function.
      Calling it here intentionally avoids routing a service-generated update
      through the socket authorization/filter path a second time.
    */
    return commandIssuer(roverId, payload) !== false;
  } catch (err) {
    logger.warn('Failed to issue overcurrent protection command', {
      roverId,
      type: payload?.type,
      error: err.message,
    });
    return false;
  }
}

function protectCommand(roverId, type, payload = {}, context = {}) {
  const state = getState(roverId);
  const bypassed = Boolean(context.bypassed);
  if (bypassed !== state.bypassed) {
    resetProtectionState(state, bypassed);
  }

  if (type === 'drive' && payload?.driveDirect) {
    state.driveIntent = {
      left: finiteNumber(payload.driveDirect.left),
      right: finiteNumber(payload.driveDirect.right),
    };

    if (bypassed) {
      state.lastDriveOutput = { ...state.driveIntent };
      state.lastDriveOutputAt = Date.now();
      return { ...payload, driveDirect: { ...state.driveIntent } };
    }

    const neutral = !state.driveIntent.left && !state.driveIntent.right;
    if (neutral) {
      /*
        A real neutral command proves the operator released their controls.
        Merely observing zero encoder motion cannot provide that assurance,
        because a held command against an obstruction also produces no motion.
      */
      state.neutralSeen = true;
      if (state.driveBlocked && state.driveClearSec >= config.clearBeforeUnlockSec) {
        releaseDriveBlock(state);
      }
    }

    const driveDirect = scaleDrive(state);
    state.lastDriveOutput = { ...driveDirect };
    state.lastDriveOutputAt = Date.now();
    return { ...payload, driveDirect };
  }

  if (type === 'motors' && payload?.motorPwm) {
    state.auxIntent = {
      main: finiteNumber(payload.motorPwm.main),
      side: finiteNumber(payload.motorPwm.side),
      vacuum: finiteNumber(payload.motorPwm.vacuum),
    };
    const motorPwm = scaleAux(state);
    state.lastAuxOutput = { ...motorPwm };
    state.lastAuxOutputAt = Date.now();
    return { ...payload, motorPwm };
  }

  return payload;
}

function maybeStopDrive(roverId, state) {
  if (state.bypassed || state.driveBlocked || !hasDriveIntent(state)) return;
  const stalledWheel = ['leftWheel', 'rightWheel'].find((key) => state.motors[key].stress >= 1);
  if (!stalledWheel) return;

  state.driveBlocked = true;
  state.neutralSeen = false;
  state.driveClearSec = 0;
  state.stopReason = stalledWheel;
  state.lastDriveOutputAt = Date.now();
  state.lastDriveOutput = { left: 0, right: 0 };
  issueAdjustedCommand(roverId, {
    type: 'drive',
    driveDirect: { left: 0, right: 0 },
  });
  issueAdjustedCommand(roverId, { type: 'song', song: { notes: [{ note: 76, duration: 8 }, { note: 72, duration: 8 }, { note: 67, duration: 16 }] } });
  logger.warn('Stopped rover after persistent wheel overcurrent', {
    roverId,
    motor: stalledWheel,
  });
}

function maybeResendScaledOutputs(roverId, state, now) {
  if (state.bypassed) return;

  /*
    A held keyboard/gamepad value may not emit another browser command while
    telemetry continues changing the cap. Rate-limited resends make each new
    server calculation effective without requiring the user to move the
    control again or flooding the Pi websocket at sensor-frame cadence.
  */
  const nextDriveOutput = scaleDrive(state);
  if (
    hasDriveIntent(state)
    && !state.driveBlocked
    && !driveOutputsEqual(nextDriveOutput, state.lastDriveOutput)
    && now - state.lastDriveOutputAt >= config.outputRateMs
  ) {
    const issued = issueAdjustedCommand(roverId, {
      type: 'drive',
      driveDirect: nextDriveOutput,
    });
    if (issued) {
      state.lastDriveOutputAt = now;
      state.lastDriveOutput = { ...nextDriveOutput };
    }
  }

  const nextAuxOutput = scaleAux(state);
  if (
    hasAuxIntent(state)
    && !auxOutputsEqual(nextAuxOutput, state.lastAuxOutput)
    && now - state.lastAuxOutputAt >= config.outputRateMs
  ) {
    const issued = issueAdjustedCommand(roverId, {
      type: 'motors',
      motorPwm: nextAuxOutput,
    });
    if (issued) {
      state.lastAuxOutputAt = now;
      state.lastAuxOutput = { ...nextAuxOutput };
    }
  }
}

function processTelemetry(roverId, sensors = {}, now = Date.now()) {
  const state = getState(roverId);
  const timestamp = finiteNumber(now, Date.now());
  const previousAt = state.lastTelemetryAt;
  state.lastTelemetryAt = timestamp;

  const rawDeltaSec = previousAt > 0 ? Math.max(0, (timestamp - previousAt) / 1000) : 0;
  // Admin bypass means telemetry remains visible but cannot build hidden
  // stress or schedule a delayed stop.
  const deltaSec = state.bypassed
    ? 0
    : Math.min(config.maxTelemetryDeltaSec, rawDeltaSec);
  const flags = sensors?.wheelOvercurrents || {};
  const speeds = sensors?.wheelSpeedsMmPerSecond || {};

  updateWheelMotor(state.motors.leftWheel, {
    overcurrent: flags.leftWheel,
    command: state.lastDriveOutput.left,
    intent: state.driveIntent.left,
    measured: speeds.left,
    currentMa: sensors?.wheelLeftCurrentMa,
    deltaSec,
  });
  updateWheelMotor(state.motors.rightWheel, {
    overcurrent: flags.rightWheel,
    command: state.lastDriveOutput.right,
    intent: state.driveIntent.right,
    measured: speeds.right,
    currentMa: sensors?.wheelRightCurrentMa,
    deltaSec,
  });
  updateBrushMotor(state.motors.mainBrush, {
    overcurrent: flags.mainBrush,
    command: state.auxIntent.main,
    currentMa: sensors?.mainBrushCurrentMa,
    deltaSec,
  });
  updateBrushMotor(state.motors.sideBrush, {
    overcurrent: flags.sideBrush,
    command: state.auxIntent.side,
    currentMa: sensors?.sideBrushCurrentMa,
    deltaSec,
  });

  const wheelOvercurrent = Boolean(flags.leftWheel || flags.rightWheel);
  state.driveClearSec = wheelOvercurrent ? 0 : state.driveClearSec + deltaSec;
  if (
    state.driveBlocked
    && state.neutralSeen
    && state.driveClearSec >= config.clearBeforeUnlockSec
  ) {
    releaseDriveBlock(state);
  }

  maybeStopDrive(roverId, state);
  maybeResendScaledOutputs(roverId, state, timestamp);
  return getPublicState(roverId);
}

function getStatus(state) {
  const anyOvercurrent = MOTOR_KEYS.some((key) => state.motors[key].overcurrent);
  if (state.bypassed && anyOvercurrent) return 'bypassed';
  if (state.driveBlocked) return 'stopped';
  const anyLimited = MOTOR_KEYS.some((key) => state.motors[key].cap < 1);
  if (anyLimited && anyOvercurrent) return 'limiting';
  // The raw Roomba flag is useful operator information even while stress is
  // still inside the transient grace region. Reporting it separately keeps
  // HUD visibility immediate without falsely claiming output is being scaled.
  if (anyOvercurrent) return 'overcurrent';
  // Stress below the command-limiting grace threshold still represents a
  // recent hardware event. Keeping recovery visible until it reaches zero
  // prevents the HUD from vanishing the instant the raw flag clears.
  const anyStress = MOTOR_KEYS.some((key) => state.motors[key].stress > 0);
  if (anyStress) return 'recovering';
  return 'idle';
}

function getPublicState(roverId) {
  const state = getState(roverId);
  const motors = MOTOR_KEYS.reduce((result, key) => {
    // Rolling samples are internal evidence, not UI state. Excluding them
    // keeps every sensor frame compact while exposing the resulting ratio and
    // classification needed to explain the service's decision.
    const { progressSamples: _progressSamples, windowCommandSign: _windowCommandSign, ...motor } = state.motors[key];
    result[key] = motor;
    return result;
  }, {});
  return {
    status: getStatus(state),
    bypassed: state.bypassed,
    drive: {
      cap: getDriveCap(state),
      blocked: state.driveBlocked,
      requiresNeutral: state.driveBlocked,
      clearSec: state.driveClearSec,
      stopReason: state.stopReason,
    },
    motors,
    config: { ...config },
  };
}

function cleanupRover(roverId) {
  states.delete(String(roverId || ''));
}

module.exports = {
  configureCommandIssuer,
  protectCommand,
  processTelemetry,
  cleanupRover,
};
