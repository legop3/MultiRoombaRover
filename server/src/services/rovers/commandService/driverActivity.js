// Driver Activity
// Purpose: Tells deliberate driving apart from automatic setup and cleanup commands, and remembers who drove last.
const lastDriveActivity = new Map(); // roverId -> { ts, socketId, direction, speed, isAdmin }

function getCommandMotionMagnitude(type, payload = {}) {
  if (type === 'drive') {
    const driveDirect = payload?.driveDirect || {};
    const left = Math.abs(Number(driveDirect.left) || 0);
    const right = Math.abs(Number(driveDirect.right) || 0);
    return Math.max(left, right);
  }

  if (type === 'motors') {
    const motorPwm = payload?.motorPwm || {};
    const main = Math.abs(Number(motorPwm.main) || 0);
    const side = Math.abs(Number(motorPwm.side) || 0);
    const vacuum = Math.abs(Number(motorPwm.vacuum) || 0);
    return Math.max(main, side, vacuum);
  }

  return 0;
}

function shouldRecordTurnActivity(type, payload = {}) {
  /*
    The turn idle-skip timer is a user-intent timer, not a generic command timer.
    Some commands are emitted by the browser as setup/cleanup work while the
    driver is literally doing nothing. Counting those commands as activity lets
    a totally idle client keep a turn forever, because recordActivity disarms
    the idle skip for the rest of that turn.
  */
  if (type === 'sensorStream') {
    /*
      Sensor streaming is enabled automatically when the UI has a rover
      assignment and can also be resent after harmless React/session churn.
      It is not proof that the driver touched a control.
    */
    return false;
  }

  if (type === 'drive' || type === 'motors') {
    /*
      Zero drive/motor packets are safety cleanup packets. The keyboard manager,
      gamepad manager, blur handlers, and turn transitions can all send zeros
      without human intent, so only non-zero motion should disarm idle skip.
    */
    return getCommandMotionMagnitude(type, payload) > 0;
  }

  if (type === 'horn') {
    /*
      Starting the horn is a deliberate action. Stopping it can be automatic
      after a timeout or key release, so the stop packet should not be the event
      that proves the driver is active.
    */
    return payload?.horn?.action !== 'stop';
  }

  /*
    Other accepted commands are left as activity because they are tied to an
    explicit user control: servo moves, headlight/laser toggles, raw OI commands,
    songs, reboot/update admin actions, and similar commands.
  */
  return true;
}

function getRecentDriveActivity(windowMs, options = {}) {
  const now = Date.now();
  const results = [];
  for (const [roverId, info] of lastDriveActivity.entries()) {
    if (!info || now - info.ts > windowMs) continue;
    if (options.excludeAdmins && info.isAdmin) continue;
    results.push({ roverId, ...info });
  }
  return results;
}

function noteDriveActivity(roverId, { left, right }, socketId, isAdmin) {
  const speed = Math.max(Math.abs(left), Math.abs(right));
  if (!(speed > 0)) return;
  let direction = 'turn';
  if (left > 0 && right > 0) direction = 'forward';
  if (left < 0 && right < 0) direction = 'backward';
  lastDriveActivity.set(roverId, { ts: Date.now(), socketId, direction, speed, isAdmin });
}

function noteUserIntent(socket, roverId, type, payload) {
  if (!shouldRecordTurnActivity(type, payload)) return;
  // Both are best-effort: bookkeeping must never fail a command that was delivered.
  // Commands issued by services, including the idle service's own cleanup, never get
  // here. The requires are lazy because both services also load this one.
  try {
    require('../turnService').recordActivity(roverId, socket.id);
  } catch { /* see above */ }
  try {
    require('../../home/idleService').noteOperatorActivity(socket, { kind: 'rover', roverId: String(roverId), type });
  } catch { /* see above */ }
}

module.exports = { getCommandMotionMagnitude, getRecentDriveActivity, noteDriveActivity, noteUserIntent };
