// Overseer Runtime State
// Purpose: Keeps the overseer's run history, memory and live status, and shows changes to admins as they happen.
const io = require('../../../globals/io');
const { isAdmin } = require('../../access/roleService');
const { sendSystemMessage } = require('../chatService');
const { PROMPT_PATH, MAX_RUN_HISTORY } = require('./constants');
const { buildAdminState } = require('./runtimeHelpers');
const { loadMemory, saveMemory, createDefaultMemory, summarizeMemory } = require('./memoryStore');
const { settings, describeSettings } = require('./settings');

const runtime = {
  timer: null,
  inFlight: false,
  tickCount: 0,
  generationCount: 0,
  generationTotalMs: 0,
  runHistory: [],
  liveToolCalls: [],
  pendingDirectAddressRun: false,
  lastDecisionAt: null,
  memoryStore: loadMemory(),
  contextResetAt: Date.now(),
};

// What the previous run saw and answered; clearing the history blanks all of it together.
const EMPTY_LAST_RUN = {
  lastSystemPrompt: null,
  lastStateUpdate: null,
  lastTranscript: null,
  lastAvailableTools: null,
  lastBlockedTools: null,
  lastModelMessages: null,
  lastModelInputAt: null,
  lastModelOutputAt: null,
  lastModelRawOutput: null,
  lastDecision: null,
  lastChatDraft: null,
  lastRequestedActions: null,
  lastActionResults: null,
};

let status = {
  ...describeSettings(),
  ...EMPTY_LAST_RUN,
  promptPath: PROMPT_PATH,
  running: false,
  inFlight: false,
  phase: 'idle',
  phaseAt: Date.now(),
  tickCount: 0,
  currentRunId: null,
  nextRunAt: null,
  lastTickAt: null,
  lastTriggerReason: null,
  lastLiveToolCalls: null,
  lastOutcome: null,
  lastReason: null,
  voteStatus: null,
  lastError: null,
  lastErrorDetails: null,
  lastFailedAt: null,
  lastGenerationMs: null,
  avgGenerationMs: null,
  generationCount: 0,
  updatedAt: Date.now(),
};

const getStatus = () => status;
const getAdminState = () => buildAdminState(status, runtime.runHistory);

function updateStatus(patch = {}) {
  status = { ...status, ...patch, updatedAt: Date.now() };
  const payload = getAdminState();
  io.sockets.sockets.forEach((socket) => {
    if (!isAdmin(socket)) return;
    socket.emit('overseer:state', payload);
  });
}

function buildMemorySnapshot() {
  // The public UI only needs the same compact text summary that the overseer
  // already reasons over. Keeping this as text avoids exposing the raw mutable
  // store shape as a browser-facing contract.
  return {
    summary: summarizeMemory(runtime.memoryStore),
    updatedAt: Number(runtime.memoryStore?.updatedAt) || Date.now(),
  };
}

function emitMemoryToSocket(socket) {
  socket.emit('overseer:memory', buildMemorySnapshot());
}

function emitMemoryToAll() {
  // Memory writes are rare and user-visible, so broadcast immediately instead
  // of waiting for unrelated session sync events to refresh the popup.
  io.sockets.sockets.forEach((socket) => emitMemoryToSocket(socket));
}

function setMemory(memory) {
  runtime.memoryStore = saveMemory(memory);
  emitMemoryToAll();
}

function pushRun(run = {}) {
  runtime.runHistory = [...runtime.runHistory.slice(-(MAX_RUN_HISTORY - 1)), run];
}

function pushLiveToolCall(entry = {}) {
  runtime.liveToolCalls = [...runtime.liveToolCalls.slice(-49), { at: Date.now(), ...entry }];
  updateStatus({ lastLiveToolCalls: runtime.liveToolCalls });
}

function emitStateToSocket(socket) {
  if (!isAdmin(socket)) return;
  socket.emit('overseer:state', getAdminState());
}

function clearHistory(reason, { resetPersistentMemory = true, sendConfirmation = false } = {}) {
  runtime.contextResetAt = Date.now();
  runtime.runHistory = [];
  runtime.liveToolCalls = [];
  runtime.lastDecisionAt = null;
  runtime.generationCount = 0;
  runtime.generationTotalMs = 0;
  if (resetPersistentMemory) {
    setMemory(createDefaultMemory());
  }
  updateStatus({
    phase: 'idle',
    currentRunId: null,
    ...EMPTY_LAST_RUN,
    lastLiveToolCalls: [],
    lastOutcome: 'cleared',
    lastReason: reason,
  });
  if (sendConfirmation) {
    sendSystemMessage('Context cleared.', { nickname: settings.name, bot: true, profileImage: settings.profileImageUrl });
  }
}

module.exports = {
  runtime,
  getStatus,
  getAdminState,
  updateStatus,
  pushRun,
  pushLiveToolCall,
  setMemory,
  emitMemoryToSocket,
  emitStateToSocket,
  clearHistory,
};
