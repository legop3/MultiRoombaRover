import CardFrame from '../../../ui/CardFrame.jsx';
import MonitorInspector from './MonitorInspector.jsx';

export default function OverseerControlPanel({ state, onClearHistory, clearingHistory }) {
  if (!state) {
    return <CardFrame title="Overseer control" bodyClassName="p-0.5 text-xs text-slate-400">Waiting for status.</CardFrame>;
  }

  const runtime = state.runtime || {};
  const cfg = state.config || {};
  const output = state.output || {};
  const timings = state.timings || {};
  const input = state.input || {};
  const errors = state.errors || {};
  const renderModelMessages = () => {
    const messages = Array.isArray(input.modelMessages) ? input.modelMessages : [];
    if (!messages.length) return '<none>';
    return messages
      .map((msg, idx) => {
        const role = String(msg?.role || 'unknown').toUpperCase();
        const content = String(msg?.content || '');
        return `#${idx + 1} ${role}\n${content}`;
      })
      .join('\n\n----------------------------------------\n\n');
  };

  return (
    <CardFrame title="Overseer control" bodyClassName="min-w-0 space-y-0.5 p-0.5 text-xs [&_pre]:max-h-64 [&_pre]:overflow-auto" actions={
      <button type="button" onClick={onClearHistory} disabled={clearingHistory} className="button-danger text-xs">
        {clearingHistory ? 'Clearing…' : 'Clear history'}
      </button>
    }>
      <p className="font-semibold">{output.normalized || output.outcome || runtime.phase || 'Waiting for a decision'}</p>
      {output.reason && <p>{output.reason}</p>}
      {errors.message && <p role="alert">{errors.message}</p>}
      <MonitorInspector views={{
        Runtime: () => <dl className="grid grid-cols-[auto_1fr] gap-x-0.5 gap-y-0.5">
          {Object.entries({
            Status: runtime.running ? 'Running' : 'Stopped', Phase: runtime.phase, Tick: runtime.tickCount,
            Trigger: runtime.lastTriggerReason, Name: cfg.name, Model: cfg.model,
            'Observe only': cfg.observeOnly ? 'Yes' : 'No', Outcome: output.outcome,
            'Generation time': timings.lastGenerationMs != null && `${timings.lastGenerationMs} ms`,
            'Model input': input.modelInputAt && new Date(input.modelInputAt).toLocaleString(),
            'Model output': output.outputAt && new Date(output.outputAt).toLocaleString(),
          }).map(([name, value]) => <div className="contents" key={name}><dt>{name}</dt><dd>{value || (value === 0 ? 0 : '-')}</dd></div>)}
        </dl>,
        Context: () => input.stateUpdate || '',
        'Model input': renderModelMessages,
        'System prompt': () => input.systemPrompt || '',
        Transcript: () => JSON.stringify(input.transcript || [], null, 2),
        Tools: () => JSON.stringify({ available: input.availableTools, blocked: input.blockedTools }, null, 2),
        'Model output': () => output.raw || '',
        'Tool calls': () => JSON.stringify(output.liveToolCalls || [], null, 2),
        'Recent runs': () => JSON.stringify(state.history || [], null, 2),
        'Full payload': () => JSON.stringify(state, null, 2),
      }} />
    </CardFrame>
  );
}
