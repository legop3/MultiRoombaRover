// Overseer Control Service
// Purpose: Decides when the language-model overseer runs: on a timer while people vote for it, or when someone addresses it by name.
const io = require('../../../globals/io');
const logger = require('../../../globals/logger').child('overseerControl');
const { registerConfigurationHandler } = require('../../../configuration');
const { isAdmin, roleEvents } = require('../../access/roleService');
const { getMode, MODES, modeEvents } = require('../../access/modeManager');
const { verificationEvents } = require('../../access/verificationService');
const { homeAssistantEvents } = require('../../home/homeAssistantService');
const { neatoEvents } = require('../../home/neatoService');
const { liftEvents } = require('../../home/liftService');
const roverManager = require('../../rovers/roverManager');
const { subscribe } = require('../../core/eventBus');
const { buildFailureInfo } = require('./runtimeHelpers');
const { settings, applySettings, describeSettings, mentionsConfiguredName } = require('./settings');
const {
  runtime,
  getStatus,
  getAdminState,
  updateStatus,
  emitMemoryToSocket,
  emitStateToSocket,
  clearHistory,
} = require('./runtimeState');
const { buildVoteStatus } = require('./voteStatus');
const { runDecision } = require('./decisionRun');

// A failed run is recorded for admins; the next one still gets its turn.
async function runOnce(triggerReason, statusPatch) {
  runtime.tickCount += 1;
  runtime.inFlight = true;
  updateStatus({
    inFlight: true,
    tickCount: runtime.tickCount,
    lastTickAt: Date.now(),
    lastTriggerReason: triggerReason,
    ...statusPatch,
  });
  try {
    await runDecision(triggerReason);
  } catch (err) {
    const failure = buildFailureInfo(err);
    updateStatus({
      phase: 'failed',
      lastError: failure.message,
      lastErrorDetails: failure.details,
      lastFailedAt: Date.now(),
      lastOutcome: 'failed',
      lastReason: 'exception',
    });
  } finally {
    runtime.inFlight = false;
  }
}

async function tick() {
  // The scheduler is deliberately loop-only: every completed
  // timer means exactly one model request, and the next timer is not installed
  // until the current request has completely finished.
  //
  // setTimeout handles are one-shot. Clearing the reference at the beginning of
  // the callback makes scheduler ownership obvious: if any gate reevaluation
  // happens while this tick is running, startScheduler can see that work is
  // already in-flight and will not create a competing timer.
  runtime.timer = null;

  if (runtime.inFlight) {
    // This is a defensive guard for unusual event-loop races or manual calls.
    // Sending the same model input twice is worse than skipping one interval,
    // so a re-entrant tick is ignored and the active tick remains responsible
    // for scheduling the next pass.
    updateStatus({
      phase: 'idle',
      lastOutcome: 'skipped',
      lastReason: 'loop tick skipped while model request is in flight',
    });
    return;
  }

  await runOnce('loop_tick', { phase: 'loop_tick' });
  if (getStatus().running) {
    const nextRunAt = Date.now() + settings.gateIntervalMs;
    updateStatus({ inFlight: false, currentRunId: null, phase: 'idle', nextRunAt });

    // The next timer is installed after all async work completes. This keeps
    // Ollama calls strictly serialized even when a generation takes longer
    // than gateIntervalMs.
    runtime.timer = setTimeout(tick, settings.gateIntervalMs);
  } else {
    updateStatus({ inFlight: false, currentRunId: null, nextRunAt: null });
  }
}

function getDirectAddressSkipReason() {
  if (!settings.enabled) return 'overseerControl.enabled is false';
  if (!settings.directAddressMode) return 'overseerControl.mode is not directAddress';
  if (getMode() === MODES.LOCKDOWN) return 'paused during lockdown';
  return null;
}

async function runDirectAddressCycle(triggerReason = 'direct_address') {
  const skipReason = getDirectAddressSkipReason();
  if (skipReason) {
    updateStatus({
      lastOutcome: 'skipped',
      lastReason: skipReason,
    });
    return;
  }

  if (runtime.inFlight) {
    // Direct-address mode should not create overlapping Ollama requests. If a
    // user addresses the overseer while a generation is active, remember that a
    // follow-up pass is needed and collapse any additional mentions into that
    // single pending pass. This keeps chat responsive without stampeding the
    // local model server.
    runtime.pendingDirectAddressRun = true;
    updateStatus({
      lastOutcome: 'queued',
      lastReason: 'direct-address request queued while model request is in flight',
    });
    return;
  }

  do {
    runtime.pendingDirectAddressRun = false;
    await runOnce(triggerReason, { phase: 'direct_address_tick', running: true, nextRunAt: null });
    updateStatus({
      running: false,
      inFlight: false,
      currentRunId: null,
      nextRunAt: null,
      phase: getDirectAddressSkipReason() ? 'paused' : 'idle',
    });
  } while (runtime.pendingDirectAddressRun && !getDirectAddressSkipReason());
}

function stopScheduler(reason = 'paused') {
  if (runtime.timer) {
    clearTimeout(runtime.timer);
    runtime.timer = null;
  }
  updateStatus({
    running: false,
    // Stopping the scheduler cancels future work, but an already-started model
    // request may still be finishing. Preserve the in-flight flag/current run
    // so admin state does not briefly claim the service is idle while a direct
    // or autonomous decision is still awaiting Ollama.
    inFlight: runtime.inFlight,
    currentRunId: runtime.inFlight ? getStatus().currentRunId : null,
    nextRunAt: null,
    phase: runtime.inFlight ? getStatus().phase : 'paused',
    lastOutcome: 'paused',
    lastReason: reason,
  });
}

function startScheduler(reason = null) {
  // Gate changes can happen while a loop iteration is still waiting on Ollama.
  // In that case we mark the service as running again, but let the active tick's
  // finally block install the next timer. That preserves a single owner for
  // scheduling and prevents overlapping model requests.
  updateStatus({ running: true, phase: runtime.inFlight ? getStatus().phase : 'idle', lastReason: reason });
  if (runtime.timer || runtime.inFlight) return;
  runtime.timer = setTimeout(tick, settings.gateIntervalMs);
}

function evaluateSchedulerGate(reason = 'gate reevaluated') {
  const voteStatus = buildVoteStatus();
  updateStatus({ voteStatus });
  if (!settings.enabled) {
    stopScheduler('overseerControl.enabled is false');
    return;
  }
  if (settings.directAddressMode) {
    stopScheduler('direct-address mode waits for configured name mention');
    return;
  }
  if (getMode() === MODES.LOCKDOWN) {
    stopScheduler('paused during lockdown');
    return;
  }
  if (!voteStatus.gatePassed) {
    stopScheduler('paused by user vote');
    return;
  }
  startScheduler(reason);
}

io.on('connection', (socket) => {
  emitStateToSocket(socket);
  emitMemoryToSocket(socket);
  evaluateSchedulerGate('online vote update');
  socket.on('disconnect', () => evaluateSchedulerGate('online vote update'));
  socket.on('overseer:control', ({ controls } = {}, cb = () => {}) => {
    if (!isAdmin(socket)) return cb({ error: 'Not authorized' });
    const action = controls?.action || null;
    if (action === 'clearHistory') {
      clearHistory('admin requested clear history');
      return cb({ success: true, state: getAdminState() });
    }
    return cb({ error: 'Unknown overseer control action' });
  });
});

roleEvents.on('change', ({ socket }) => {
  emitStateToSocket(socket);
  evaluateSchedulerGate('online vote update');
});
subscribe('chat:message', ({ payload } = {}) => {
  const text = String(payload?.text || '').trim();
  if (payload?.bot) return;
  if (text === 'CLEAR') {
    clearHistory('chat CLEAR command', { resetPersistentMemory: false, sendConfirmation: true });
    return;
  }
  if (!settings.directAddressMode) return;
  if (!mentionsConfiguredName(text)) return;
  void runDirectAddressCycle('direct_address_chat');
});
verificationEvents.on('change', () => evaluateSchedulerGate('online vote update'));
homeAssistantEvents.on('update', () => updateStatus({ phase: getStatus().phase }));
neatoEvents.on('update', () => updateStatus({ phase: getStatus().phase }));
liftEvents.on('update', () => updateStatus({ phase: getStatus().phase }));
roverManager.managerEvents.on('rover', () => updateStatus({ phase: getStatus().phase }));
modeEvents.on('change', (mode) => {
  if (!settings.enabled) return;
  if (mode === MODES.LOCKDOWN) {
    stopScheduler('paused during lockdown');
    logger.info('overseerControl paused due to lockdown mode');
    return;
  }
  evaluateSchedulerGate(settings.observeOnly ? 'observe-only mode' : null);
});

registerConfigurationHandler('overseerControl', (overseerConfig = {}) => {
  // All scheduler and model parameters are one runtime unit. Cancel the old
  // cadence, replace them atomically, and let the normal vote/mode gate decide
  // whether the newly configured scheduler should run.
  stopScheduler('configuration changed');
  applySettings(overseerConfig);
  updateStatus(describeSettings());
  evaluateSchedulerGate('configuration changed');
});

if (!settings.enabled) {
  logger.info('overseerControl disabled');
  updateStatus({ running: false, lastReason: 'overseerControl.enabled is false' });
} else {
  if (getMode() === MODES.LOCKDOWN) {
    stopScheduler('paused during lockdown');
    logger.info('overseerControl paused on startup due to lockdown mode');
  } else if (settings.directAddressMode) {
    evaluateSchedulerGate('direct-address mode');
    logger.info('overseerControl direct-address mode enabled', describeSettings());
  } else {
    evaluateSchedulerGate(settings.observeOnly ? 'observe-only mode' : null);
    logger.info('overseerControl enabled', describeSettings());
  }
}

module.exports = {
  getVoteStatus: () => getStatus().voteStatus || buildVoteStatus(),
};
