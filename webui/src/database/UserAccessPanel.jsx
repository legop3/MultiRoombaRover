import CardFrame from '../components/CardFrame/index.jsx';

export function PermissionChoices({ permissions, defaults = false, onChange, onReset, busy }) {
  const choices = defaults ? [[false, 'Off'], [true, 'On']] : [[false, 'Off'], [null, 'Default'], [true, 'On']];
  return <CardFrame title={defaults ? 'Permission defaults' : 'Permissions'} actions={onReset && <button className="button-dark text-xs" disabled={busy || !permissions.some(p => p.override != null)} onClick={onReset}>Reset to defaults</button>} bodyClassName="grid gap-0.5 p-0.5">
    {permissions.map(p => <div key={p.key} className="surface flex flex-wrap items-center gap-x-2 gap-y-0.5 px-1 py-0.75">
      <div role="group" aria-label={p.label} className="flex gap-px">
        {choices.map(([value, label]) => {
          const active = value === (defaults ? p.defaultEnabled : p.override);
          return <button key={label} type="button" aria-pressed={active} disabled={busy}
            className={active ? 'rounded bg-sky-200 px-1 py-0.5 text-xs font-bold text-slate-950' : 'button-dark text-xs'}
            onClick={() => onChange(p.key, value)}>{active && <span aria-hidden="true">✓ </span>}{label}{value === null && (p.defaultEnabled ? ' (on)' : ' (off)')}</button>;
        })}
      </div>
      <div className="min-w-0 flex-[1_1_12rem]">
        <p className="text-sm font-semibold">{p.label}</p>
        <p className="text-xs text-slate-400">{p.description}</p>
      </div>
    </div>)}
  </CardFrame>;
}

export function AccessRequests({ requests, permissions, busy, onReview }) {
  return <CardFrame title="Permission requests" meta={requests.length} bodyClassName="grid gap-0.5 p-0.5">
    {requests.map(request => <div key={request.userId + request.key} className="surface flex flex-wrap items-center gap-1 p-1">
      <div className="flex-1"><p className="text-sm font-semibold">{request.nickname || request.userId}</p>
        <p className="text-xs text-slate-400">{permissions.find(p => p.key === request.key)?.label || request.key}</p></div>
      {['Approve','Decline'].map(action => <button key={action} disabled={busy} className="button-dark text-xs"
        onClick={() => onReview(action.toLowerCase(), request)}>{action}</button>)}
    </div>)}
    {!requests.length && <p className="p-1 text-sm text-slate-400">No pending requests.</p>}
  </CardFrame>;
}
