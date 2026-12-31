// Sends a rover back to its dock when it has been left idle off it, or keeps
// seeking the dock without getting there.
const logger = require('../../../globals/logger').child('roverManager');
const { sendAlert } = require('../../notices/alertService');
const { publishEvent } = require('../../core/eventBus');
const { ALERT_COLOR, IDLE_UNDOCKED_MS, PASSIVE_UNDOCKED_MS, DOCK_GUARD_RETRY_MS } = require('./constants');
const { rovers } = require('./state');

const guards = new Map();

function getGuard(roverId) {
  if (!guards.has(roverId)) {
    guards.set(roverId, { idleUndockedSince: null, passiveUndockedSince: null, reason: null, timer: null });
  }
  return guards.get(roverId);
}

function stopDockGuard(roverId) {
  clearInterval(guards.get(roverId)?.timer);
  guards.delete(roverId);
}

function requestDocking(roverId) {
  if (!rovers.has(roverId)) {
    stopDockGuard(roverId);
    return;
  }
  const { issueCommand } = require('../commandService');
  try {
    issueCommand(roverId, { type: 'autoDock' });
  } catch (err) {
    logger.warn('Dock guard command failed', roverId, err.message);
  }
}

function startDockGuard(record, reason, idleMs) {
  const guard = getGuard(record.id);
  guard.reason = reason;
  const reasonText = reason === 'passive' ? 'passive mode' : 'idle and undocked';
  sendAlert({
    color: ALERT_COLOR,
    title: 'Dock Guard Triggered',
    message: `${record.id} ${reasonText}. Seeking dock until movement.`,
  });
  publishEvent({
    source: 'roverManager',
    type: 'rover.dockGuard',
    payload: { roverId: record.id, reason, reasonText, idleMs },
  });
  guard.timer = setInterval(() => requestDocking(record.id), DOCK_GUARD_RETRY_MS);
  requestDocking(record.id);
}

function evaluateDockGuard(record) {
  const { docked, docking: seeking } = record.roverState || {};
  const { phase } = require('../dockingService').snapshot(record);
  // Unknown hardware state must not trigger automatic movement.
  if (docked == null || phase === 'undocking' || phase === 'assisting') {
    stopDockGuard(record.id);
    return;
  }
  const guard = getGuard(record.id);
  const now = Date.now();
  const idleMs = record.lastMovementAt ? now - record.lastMovementAt : 0;
  const idleOffDock = !docked && idleMs >= 1000;
  const abandoned = idleOffDock && record.drivers.size === 0;
  const stuckSeeking = idleOffDock && seeking === true;
  guard.idleUndockedSince = abandoned ? guard.idleUndockedSince || now : null;
  guard.passiveUndockedSince = stuckSeeking ? guard.passiveUndockedSince || now : null;
  if (guard.timer) {
    if (!(guard.reason === 'passive' ? stuckSeeking : abandoned)) stopDockGuard(record.id);
  } else if (stuckSeeking && now - guard.passiveUndockedSince >= PASSIVE_UNDOCKED_MS) {
    startDockGuard(record, 'passive', idleMs);
  } else if (abandoned && now - guard.idleUndockedSince >= IDLE_UNDOCKED_MS) {
    startDockGuard(record, 'idle', idleMs);
  }
}

// Unchanged rover state does not generate events, but the deadlines still advance.
setInterval(() => rovers.forEach(evaluateDockGuard), 1000).unref();

module.exports = { evaluateDockGuard, stopDockGuard };
