// llm Helpers
// Purpose: Defines the llm Helpers module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
export function buildLlmLargeIndicatorFromState(state) {
  const runtime = state?.runtime || {};
  const output = state?.output || {};
  const errors = state?.errors || {};
  if (runtime.inFlight) {
    return {
      label: 'In flight',
      detail: runtime.reason || 'Generating commentary now',
    };
  }
  if (runtime.outcome === 'posted') {
    return {
      label: 'Posted',
      detail: output.posted ? `Last: ${output.posted}` : 'Commentary posted',
    };
  }
  if (runtime.outcome === 'skipped') {
    return {
      label: 'Skipped',
      detail: runtime.reason || 'Model chose to skip',
    };
  }
  if (runtime.outcome === 'failed') {
    return {
      label: 'Failed',
      detail: errors.message || runtime.reason || 'Tick failed',
    };
  }
  return {
    label: runtime.running ? 'Idle' : 'Stopped',
    detail: runtime.reason || 'Waiting for next tick',
  };
}

export function buildLlmConversationRowsFromMessages(modelMessages, rawOutput) {
  const now = Date.now();
  const messages = Array.isArray(modelMessages) ? modelMessages : [];
  const rows = messages.map((entry, index) => {
    const role = String(entry?.role || '').toLowerCase();
    const content =
      typeof entry?.content === 'string' ? entry.content : JSON.stringify(entry?.content ?? null, null, 2);
    const nickname =
      role === 'system'
        ? 'LLM System'
        : role === 'assistant'
        ? 'LLM Context'
        : role === 'user'
        ? 'LLM Input'
        : 'LLM Message';
    return {
      id: `llm-msg-${index}`,
      message: {
        ts: now + index,
        nickname,
        text: content,
        role: 'spectator',
        bot: role === 'system',
      },
    };
  });
  if (rawOutput != null) {
    const raw = String(rawOutput);
    rows.push({
      id: 'llm-output',
      message: {
        ts: now + rows.length + 1,
        nickname: 'LLM Output',
        text: raw.trim() ? raw : '<empty>',
        role: 'spectator',
        bot: true,
      },
    });
  }
  return rows;
}
