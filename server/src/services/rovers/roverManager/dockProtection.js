// Reacts when a parked rover is pushed off its dock: stops whichever other rover
// most likely did it, and removes a driver who keeps doing it.
const logger = require('../../../globals/logger').child('roverManager');
const { sendAlert } = require('../../notices/alertService');
const { ALERT_COLOR, DOCK_GUARD_WINDOW_MS, BACKOFF_MS, BACKOFF_SPEED } = require('./constants');
const { rovers } = require('./state');

const MAX_STRIKES = 3;
const STRIKE_RESET_MS = 5 * 60 * 1000;

const nudgeTimers = new Map();
/*
  Strikes are keyed by driver socket because the moderation action
  removes a person from control, not a rover from service. The last rover is
  still tracked so "three in a row" means repeated bump-off-dock incidents
  by the same browser session without a different rover resetting context.
*/
const strikesBySocket = new Map();

function nudgeRover(roverId, speed) {
  const { issueCommand } = require('../commandService');
  clearTimeout(nudgeTimers.get(roverId));
  try {
    issueCommand(roverId, { type: 'drive', driveDirect: { left: speed, right: speed } });
  } catch (err) {
    logger.warn('Dock protection nudge failed', roverId, err.message);
    return;
  }
  nudgeTimers.set(
    roverId,
    setTimeout(() => {
      try {
        issueCommand(roverId, { type: 'drive', driveDirect: { left: 0, right: 0 } });
      } catch (err) {
        logger.warn('Dock protection backoff stop failed', roverId, err.message);
      }
    }, BACKOFF_MS),
  );
}

function recordStrike({ socketId, roverId }) {
  if (!socketId) return 0;
  const now = Date.now();
  const previous = strikesBySocket.get(socketId);
  /*
    Consecutive protection hits should punish repeated behavior, not stale
    memory from some unrelated rover interaction. Switching suspect rover
    resets the count because the dock-protection heuristic has a different
    physical context and should earn its own three-strike sequence.
  */
  const consecutive = previous?.roverId === roverId && now - previous.updatedAt <= STRIKE_RESET_MS;
  const count = consecutive ? previous.count + 1 : 1;
  strikesBySocket.set(socketId, { count, roverId, updatedAt: now });
  return count;
}

function removeDriver({ socketId, roverId }, strikes) {
  /*
    Release through assignmentService so rover membership, turn queues, and
    the browser-facing removal notice all move together. Directly editing
    roverManager sets here would skip queue cleanup and produce stale UI.
  */
  require('../assignmentService').forceReleaseWithNotice(roverId, socketId, {
    title: 'Removed for dock protection',
    message: `You were removed from ${roverId} after triggering bump-off-dock protection ${strikes} times in a row.`,
    reasonCode: 'dock-protection',
  });
  strikesBySocket.delete(socketId);
  sendAlert({
    color: ALERT_COLOR,
    title: 'Driver removed',
    message: `${socketId} removed from ${roverId} after ${strikes} dock-protection triggers.`,
  });
}

function handleIdleUndock(undockedRecord) {
  if (undockedRecord.drivers.size > 0) return;
  const now = Date.now();
  const { getRecentDriveActivity, setDriveCooldown, issueCommand } = require('../commandService');
  const bumpedRecently = ({ roverId }) => {
    const lastBumpAt = rovers.get(roverId)?.lastBumpAt;
    return Boolean(lastBumpAt) && now - lastBumpAt <= DOCK_GUARD_WINDOW_MS;
  };
  const candidates = getRecentDriveActivity(DOCK_GUARD_WINDOW_MS, { excludeAdmins: true })
    .filter((candidate) => candidate.roverId !== undockedRecord.id)
    .sort((a, b) => b.ts - a.ts);
  const suspect = candidates.find(bumpedRecently) || candidates[0];
  if (!suspect || !rovers.has(suspect.roverId)) return;
  const strikes = recordStrike(suspect);
  sendAlert({
    color: ALERT_COLOR,
    title: 'Dock protection',
    message: `${undockedRecord.id} undocked while idle; stopping ${suspect.roverId}${strikes ? ` (${strikes}/${MAX_STRIKES})` : ''}.`,
  });
  try {
    issueCommand(suspect.roverId, { type: 'drive', driveDirect: { left: 0, right: 0 } });
    issueCommand(suspect.roverId, { type: 'motors', motorPwm: { main: 0, side: 0, vacuum: 0 } });
  } catch (err) {
    logger.warn('Dock protection stop failed', suspect.roverId, err.message);
  }
  setDriveCooldown(suspect.roverId, DOCK_GUARD_WINDOW_MS);
  // Move away from whatever it hit, or on past the dock if it hit nothing.
  nudgeRover(suspect.roverId, bumpedRecently(suspect) ? -BACKOFF_SPEED : BACKOFF_SPEED);
  if (strikes >= MAX_STRIKES) removeDriver(suspect, strikes);
}

module.exports = { handleIdleUndock };
