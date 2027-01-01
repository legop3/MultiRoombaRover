// Overseer Decision Run
// Purpose: One complete pass: describe the current situation to the model, run the tools it picks, and post its reply.
const fsp = require('fs/promises');
const io = require('../../../globals/io');
const { loadConfig } = require('../../../configuration');
const { getMode } = require('../../access/modeManager');
const homeAssistantService = require('../../home/homeAssistantService');
const activityControls = require('../../home/homeAssistantActivitiesService');
const neatoService = require('../../home/neatoService');
const liftService = require('../../home/liftService');
const buttonBoxService = require('../../home/buttonBoxService');
const roverManager = require('../../rovers/roverManager');
const { getRecentMessages, sendSystemMessage } = require('../chatService');
const { isPublicChatTargetId } = require('../chatService/contextBuilders');
const { PROMPT_PATH, MAX_CHAT_CONTEXT, MAX_BOT_CONTEXT } = require('./constants');
const { toStateUpdate, buildToolState, buildConversation, buildModelMessages, formatTimeContext } = require('./contextBuilder');
const { buildOllamaTools, executeToolAction } = require('./tools');
const { summarizeMemory } = require('./memoryStore');
const { settings } = require('./settings');
const { runtime, updateStatus, pushRun, pushLiveToolCall, setMemory } = require('./runtimeState');

async function readPrompt() {
  const raw = await fsp.readFile(PROMPT_PATH, 'utf8');
  const prompt = String(raw || '').replace(/<NAME>/g, settings.name).trim();
  if (!prompt) throw new Error(`Prompt file empty: ${PROMPT_PATH}`);
  return prompt;
}

function buildRosterSummary() {
  return roverManager
    .getRoster()
    .filter((rover) => roverManager.canReplayRoverId(rover?.id))
    .map((rover) => {
      const roverId = String(rover?.id || '');
      const record = roverManager.rovers.get(roverId);
      const driverSocketIds = record?.drivers ? Array.from(record.drivers) : [];
      const drivers = driverSocketIds
        .map((socketId) => {
          const socket = io.sockets.sockets.get(socketId);
          const nickname = String(socket?.data?.nickname || socket?.data?.user?.username || '').trim();
          return nickname || socketId;
        })
        .filter(Boolean);
      const state = record?.roverState;
      const statusTag = state?.docked === true ? 'docked' : state?.docking === true ? 'docking' : state?.drivingMode === true ? 'driving' : state?.drivingMode === false ? 'idle' : 'unknown';
      return {
        id: roverId || 'unknown',
        statusTag,
        drivers,
      };
    });
}

function normalizeToolCalls(payload = null) {
  const calls = Array.isArray(payload?.message?.tool_calls) ? payload.message.tool_calls : [];
  return calls
    .map((call) => {
      const fn = call?.function || {};
      const tool = String(fn.name || '').trim();
      if (!tool) return null;
      let args = fn.arguments;
      if (typeof args === 'string') {
        try {
          args = JSON.parse(args);
        } catch {
          args = {};
        }
      }
      if (!args || typeof args !== 'object') args = {};
      return { tool, args };
    })
    .filter(Boolean);
}

function inferDecision({ toolCalls, chatText }) {
  const hasTools = (toolCalls || []).length > 0;
  const hasChat = Boolean(String(chatText || '').trim());
  if (hasTools && hasChat) return 'ACTION+CHAT';
  if (hasTools) return 'ACTION';
  if (hasChat) return 'CHAT';
  return 'SKIP';
}

function normalizeChatDraft(text) {
  const next = String(text || '').trim();
  if (!next) return null;
  if (next.toUpperCase() === 'SKIP') return null;
  return next;
}

function summarizeResult(result) {
  if (!result || typeof result !== 'object') return null;
  if (Object.prototype.hasOwnProperty.call(result, 'ok')) return { ok: Boolean(result.ok) };
  return null;
}

// Tools run strictly in the order requested, so each result lines up with its request.
function buildToolCallFeedEntries(toolCalls, actionResults) {
  return toolCalls.map(({ tool, args }, index) => {
    const { ok, error, result } = actionResults[index];
    const blocked = error && (error.includes('blocked') || error.includes('unavailable'));
    return {
      tool,
      status: ok ? 'ok' : blocked ? 'blocked' : 'error',
      args,
      result: summarizeResult(result),
      error: error || null,
    };
  });
}

function buildRecentEventsSummary(now) {
  const events = (runtime.liveToolCalls || [])
    .filter((entry) => entry && (entry.phase === 'ok' || entry.phase === 'error' || entry.phase === 'blocked'))
    .slice(-3)
    .map((entry) => {
      const tool = String(entry.tool || 'unknown');
      const phase = String(entry.phase || 'unknown');
      const err = entry.error ? ` error=${String(entry.error).slice(0, 60)}` : '';
      return `- ${formatTimeContext(entry.at, now)} tool=${tool} phase=${phase}${err}`;
    });
  if (!events.length) return '- none';
  return events.join('\n');
}

async function runTools(toolCalls, availableIds) {
  const results = [];
  const record = (tool, phase, details) => {
    pushLiveToolCall({ phase, tool, ...details });
    results.push({ kind: 'tool', tool, ok: phase === 'ok', ...details });
  };
  for (const { tool, args } of toolCalls) {
    pushLiveToolCall({ phase: 'start', tool, args });
    if (!availableIds.includes(tool)) {
      record(tool, 'blocked', { error: 'tool unavailable or blocked' });
      continue;
    }
    try {
      const result = await executeToolAction(tool, args, {
        sendSystemMessage,
        name: settings.name,
        memoryStore: runtime.memoryStore,
        neatoService,
        liftService,
        homeAssistantService,
        buttonBoxService,
        actor: 'overseerControl',
      });
      if (result?.memory && typeof result.memory === 'object') setMemory(result.memory);
      record(tool, 'ok', { result });
    } catch (err) {
      record(tool, 'error', { error: String(err.message || err) });
    }
  }
  return results;
}

function postDecision(chatDraft, toolCalls) {
  if (!chatDraft && !(toolCalls.length && settings.postToolsOnlyMessages)) return;
  sendSystemMessage(chatDraft || '', {
    nickname: settings.name,
    bot: true,
    profileImage: settings.profileImageUrl,
    ...(toolCalls.length ? { toolCalls } : {}),
  });
}

async function runDecision(triggerReason) {
  // Use one reference time so all ages in this model request agree.
  const now = Date.now();
  const previousRunAt = runtime.lastDecisionAt;
  runtime.lastDecisionAt = now;
  const runId = runtime.tickCount;
  updateStatus({ phase: 'context_build', currentRunId: runId, lastTriggerReason: triggerReason, lastError: null, lastErrorDetails: null });

  const mode = getMode();
  const homeAssistantState = homeAssistantService.getState();
  const activityState = activityControls.getState();
  const neatoState = neatoService.getState();
  const liftState = liftService.getState();
  const roster = buildRosterSummary();

  const stateUpdate = toStateUpdate({ mode, homeAssistantState, activityState, neatoState, liftState, roster, triggerReason, timezone: loadConfig().timezone, now, previousRunAt });
  const toolState = buildToolState({ mode, homeAssistantState, activityState, neatoState, liftState });

  let chatCount = 0;
  let botCount = 0;
  const recentConversation = getRecentMessages(MAX_CHAT_CONTEXT + MAX_BOT_CONTEXT + 20, { includeSystem: true })
    .filter((entry) => Number(entry?.ts || 0) >= runtime.contextResetAt)
    .filter((entry) => {
      if (!entry?.roverId) return true;
      return isPublicChatTargetId(entry.roverId);
    })
    // Select newest entries within each budget, then restore chronological order.
    .reverse()
    .filter((entry) => entry?.bot ? ++botCount <= MAX_BOT_CONTEXT : ++chatCount <= MAX_CHAT_CONTEXT)
    .reverse();
  const conversationMessages = buildConversation({ recentMessages: recentConversation, name: settings.name, now });

  const systemPrompt = await readPrompt();
  const modelMessages = buildModelMessages({
    systemPrompt,
    stateUpdate,
    memorySummary: summarizeMemory(runtime.memoryStore),
    recentEvents: buildRecentEventsSummary(now),
    conversationMessages,
    blockedTools: toolState.blocked,
  });
  const ollamaTools = buildOllamaTools(toolState.availableIds);

  updateStatus({
    phase: 'awaiting_model',
    lastSystemPrompt: systemPrompt,
    lastStateUpdate: stateUpdate,
    lastTranscript: conversationMessages,
    lastAvailableTools: toolState.available,
    lastBlockedTools: toolState.blocked,
    lastModelMessages: modelMessages,
    lastModelInputAt: Date.now(),
  });

  const generationStart = Date.now();
  let payload = null;
  if (settings.ollamaClient && settings.model) {
    payload = await settings.ollamaClient.chat({
      model: settings.model,
      stream: false,
      keep_alive: -1,
      messages: modelMessages,
      tools: ollamaTools,
    });
  }

  const rawOutput = String(payload?.message?.content || '');
  const toolCalls = normalizeToolCalls(payload);
  const chatDraft = normalizeChatDraft(rawOutput);
  const decision = inferDecision({ toolCalls, chatText: chatDraft });

  const generationMs = Math.max(0, Date.now() - generationStart);
  runtime.generationCount += 1;
  runtime.generationTotalMs += generationMs;
  const avgGenerationMs = Math.round(runtime.generationTotalMs / runtime.generationCount);

  const { observeOnly } = settings;
  const outcome = observeOnly ? 'observed' : 'executed';
  const actionResults = observeOnly ? [] : await runTools(toolCalls, toolState.availableIds);
  if (!observeOnly) postDecision(chatDraft, buildToolCallFeedEntries(toolCalls, actionResults));

  updateStatus({
    phase: 'decision_recorded',
    lastModelOutputAt: Date.now(),
    lastModelRawOutput: rawOutput,
    lastDecision: decision,
    lastChatDraft: chatDraft,
    lastRequestedActions: toolCalls,
    lastActionResults: actionResults,
    lastOutcome: outcome,
    lastReason: observeOnly ? 'observe-only mode' : null,
    lastGenerationMs: generationMs,
    avgGenerationMs,
    generationCount: runtime.generationCount,
  });

  pushRun({
    runId,
    at: Date.now(),
    triggerReason,
    decision,
    chatDraft,
    requestedActions: toolCalls,
    actionResults,
    outcome,
    observeOnly,
    generationMs,
    blockedTools: toolState.blocked,
  });
}

module.exports = { runDecision };
