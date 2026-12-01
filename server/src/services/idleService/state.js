// Idle Service State
// Purpose: Stores runtime timer and bookkeeping state for idle automation scheduling.
// Scope: Encapsulates mutable idle-tracking data shared by idle service modules.
const runtime = {
  timer: null,
  deadlineAt: null,
  lastTriggeredAt: null,
  idleActionsCompleted: false,
  // Timestamp of last rover/PTZ operator activity; server idle is measured from here.
  lastOperatorActivityAt: Date.now(),
};

module.exports = {
  runtime,
};
