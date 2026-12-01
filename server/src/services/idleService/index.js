// Idle Service
// Purpose: Triggers a modular idle action pipeline when nobody is using rovers or PTZ.
// Scope: Observes rover + PTZ operator activity only and coordinates timer-based idle automation execution.
//
// Server idle rule: no eligible operator has used a rover control or PTZ control
// within IDLE_TIMEOUT_MS. Connected-but-quiet users, spectators, chat, admin,
// Home Assistant, rover telemetry/sensor chatter, and idleService's own cleanup
// outputs never count as activity. Nothing here tracks "users online".
const logger = require('../../globals/logger').child('idleService');
const { IDLE_TIMEOUT_MS } = require('./constants');
const { runtime } = require('./state');
const { runIdleActions } = require('./actions');
const activityControls = require('../homeAssistantActivitiesService');
const { getRole } = require('../roleService');

function setOperatorsOnline(online) {
  activityControls.setOperatorsOnline(online);
}

function isServerIdle(now = Date.now()) {
  return now - runtime.lastOperatorActivityAt >= IDLE_TIMEOUT_MS;
}

function clearIdleTimer() {
  if (runtime.timer) {
    clearTimeout(runtime.timer);
    runtime.timer = null;
    logger.info('Idle timer cleared');
  }
  runtime.deadlineAt = null;
}

function scheduleIdleTimer() {
  if (runtime.timer) return;
  if (runtime.idleActionsCompleted) {
    logger.info('Idle timer not scheduled; idle actions already completed for this idle window', {
      lastTriggeredAt: runtime.lastTriggeredAt,
    });
    return;
  }
  const delayMs = Math.max(0, runtime.lastOperatorActivityAt + IDLE_TIMEOUT_MS - Date.now());
  runtime.deadlineAt = Date.now() + delayMs;
  logger.info('Idle timer scheduled', {
    timeoutMs: IDLE_TIMEOUT_MS,
    deadlineAt: runtime.deadlineAt,
  });
  runtime.timer = setTimeout(fireIdle, delayMs);
}

async function fireIdle() {
  runtime.timer = null;
  runtime.deadlineAt = null;
  // Re-check at fire time: activity may have arrived after the timer was armed.
  if (!isServerIdle()) {
    logger.info('Idle automation skipped; rover or PTZ activity seen');
    scheduleIdleTimer();
    return;
  }
  runtime.lastTriggeredAt = Date.now();
  /*
    Mark this idle window as handled before running the action pipeline. The
    pipeline can take time and can call into services that emit their own
    state changes; setting the guard first prevents any nested refresh from
    scheduling a second timer for the same continuous idle period. Service
    outputs (issueCommand, idle automations) are not operator activity and
    never reset lastOperatorActivityAt.
  */
  runtime.idleActionsCompleted = true;
  setOperatorsOnline(false);
  const results = await runIdleActions();
  logger.info('Idle automation executed', {
    idleMs: IDLE_TIMEOUT_MS,
    resultCount: results.length,
    failures: results.filter((entry) => !entry.ok).length,
  });
  // Do not clobber activity that arrived during the pipeline: noteOperatorActivity
  // already re-armed the timer, reset the one-shot latch, and restored operatorsOnline.
}

/*
  Called by commandService (accepted rover commands, user-intent filtered) and
  ptzCameraService (PTZ hardware actions) for eligible operators. Resets the
  idle clock, re-arms the timer, resets the one-shot latch, and restores
  operatorsOnline. Callers must never invoke this for service-originated
  commands, rejected commands, spectators, or idleService's own outputs.
*/
function noteOperatorActivity(socket, details = {}) {
  // Spectators are read-only; only people actually using hardware count.
  if (getRole(socket) === 'spectator') return;
  runtime.lastOperatorActivityAt = Date.now();
  if (runtime.idleActionsCompleted) {
    logger.info('Idle action one-shot reset; rover or PTZ activity again', details);
    runtime.idleActionsCompleted = false;
  }
  clearIdleTimer();
  scheduleIdleTimer();
  setOperatorsOnline(true);
}

function refreshIdleState() {
  const idle = isServerIdle();
  setOperatorsOnline(!idle);
  if (idle) {
    scheduleIdleTimer();
  } else {
    clearIdleTimer();
  }
}

// No activity has been seen yet; first idle can fire IDLE_TIMEOUT_MS after startup.
setOperatorsOnline(false);
scheduleIdleTimer();

module.exports = {
  refreshIdleState,
  noteOperatorActivity,
  isServerIdle,
};
