import CardFrame from '../../../ui/CardFrame.jsx';

export default function AdminIpLogPanel({ entries = [] }) {
  const logs = entries || [];
  return (
    <CardFrame title="Admin IP log" meta={logs.length} bodyClassName="max-h-80 overflow-y-auto p-0.5 text-xs">
      {logs.length === 0 && <p className="text-slate-400">No admin log entries yet.</p>}
      <ol className="divide-y divide-slate-700/60">
        {logs.slice().reverse().map(entry => (
          <li key={entry.id} className="grid gap-0.5 py-0.5 break-words">
            <div className="flex flex-wrap justify-between gap-0.5 text-slate-400">
              <span>{entry.label}</span>
              <time>{entry.ts ? new Date(entry.ts).toLocaleString() : ''}</time>
            </div>
            <p>{entry.message}</p>
            {entry.ip && <code className="select-all">{entry.ip}</code>}
            {entry.meta && <details><summary className="cursor-pointer">Entry details</summary>
              <pre className="whitespace-pre-wrap break-all">{JSON.stringify(entry.meta, null, 2)}</pre>
            </details>}
          </li>
        ))}
      </ol>
    </CardFrame>
  );
}
