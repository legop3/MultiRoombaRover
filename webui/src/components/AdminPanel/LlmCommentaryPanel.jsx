import CardFrame from '../CardFrame/index.jsx';
// Llm Commentary Panel
// Purpose: Defines the Llm Commentary Panel module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useState } from 'react';
import MonitorInspector from './MonitorInspector.jsx';
import ChatMessageRow from '../ChatMessageRow/index.jsx';
import { buildLlmLargeIndicatorFromState, buildLlmConversationRowsFromMessages } from './llmHelpers.js';

export default function LlmCommentaryPanel({ state, onClearHistory, clearingHistory }) {
  const [selectedRunId, setSelectedRunId] = useState(null);
  if (!state) {
    return <CardFrame title="LLM commentary" bodyClassName="p-0.5 text-xs text-slate-400">Waiting for status.</CardFrame>;
  }
  const runtime = state.runtime || {};
  const counters = state.counters || {};
  const timings = state.timings || {};
  const input = state.input || {};
  const output = state.output || {};
  const errors = state.errors || {};
  const history = Array.isArray(state.history) ? state.history : [];
  const selectedRun =
    history.find((run) => String(run.runId) === selectedRunId) || (history.length ? history[history.length - 1] : null);
  const largeIndicator = buildLlmLargeIndicatorFromState(state);

  const statPills = [
    { label: 'running', value: runtime.running ? 'yes' : 'no' },
    { label: 'in flight', value: runtime.inFlight ? 'yes' : 'no' },
    { label: 'phase', value: runtime.phase || '--' },
    { label: 'run id', value: runtime.currentRunId ?? '--' },
    { label: 'tick count', value: runtime.tickCount ?? 0 },
    {
      label: 'last tick',
      value: runtime.lastTickAt ? new Date(runtime.lastTickAt).toLocaleString() : 'never',
    },
    {
      label: 'next run',
      value: runtime.nextRunAt ? new Date(runtime.nextRunAt).toLocaleString() : 'n/a',
    },
    { label: 'outcome', value: runtime.outcome || '--' },
    { label: 'reason', value: runtime.reason || '--' },
    { label: 'skip streak', value: counters.skipStreak ?? 0 },
    { label: 'clear count', value: counters.clearCount ?? 0 },
    { label: 'last gen', value: timings.lastGenerationMs != null ? `${timings.lastGenerationMs} ms` : '--' },
    { label: 'avg gen', value: timings.avgGenerationMs != null ? `${timings.avgGenerationMs} ms` : '--' },
    { label: 'gen count', value: timings.generationCount ?? 0 },
    { label: 'prompt chars', value: counters.promptChars ?? 0 },
    { label: 'active drivers', value: counters.snapshotSummary?.activeDrivers ?? 0 },
    { label: 'snapshot rovers', value: counters.snapshotSummary?.rovers ?? 0 },
    { label: 'snapshot chat', value: counters.snapshotSummary?.chatMessages ?? 0 },
  ];

  return (
    <CardFrame title="LLM commentary" bodyClassName="min-w-0 space-y-0.5 p-0.5 text-xs [&_pre]:max-h-64 [&_pre]:overflow-auto" actions={
      <button type="button" onClick={onClearHistory} disabled={clearingHistory} className="button-danger text-xs">
        {clearingHistory ? 'Clearing…' : 'Clear history'}
      </button>
    }>
      <div>
        <div className="text-sm font-semibold">{largeIndicator.label}</div>
        <div className="text-xs text-slate-200">{largeIndicator.detail}</div>
      </div>
      {errors.message && <p role="alert">{errors.message}</p>}
      <MonitorInspector views={{
        Conversation: () => {
          const rows = buildLlmConversationRowsFromMessages(input.modelMessages, output.raw);
          return rows.length ? rows.map(row => <ChatMessageRow key={row.id} message={row.message} />) : 'No conversation captured.';
        },
        'Recent runs': () => history.length ? <>
          <label className="flex items-center gap-0.5">Run
            <select className="field-input" value={selectedRun.runId} onChange={event => setSelectedRunId(event.target.value)}>
              {history.slice().reverse().map(run => <option key={run.runId} value={run.runId}>#{run.runId} · {run.outcome || run.phase}</option>)}
            </select>
          </label>
          <pre className="whitespace-pre-wrap break-words">{JSON.stringify(selectedRun, null, 2)}</pre>
        </> : 'No runs recorded.',
        Output: () => JSON.stringify(output, null, 2),
        Statistics: () => <dl className="grid grid-cols-[auto_1fr] gap-x-0.5 gap-y-0.5">
          {statPills.map(({ label, value }) => <div key={label} className="contents"><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>,
        Errors: () => JSON.stringify(errors, null, 2),
        'Full payload': () => JSON.stringify(state, null, 2),
      }} />
    </CardFrame>
  );
}
