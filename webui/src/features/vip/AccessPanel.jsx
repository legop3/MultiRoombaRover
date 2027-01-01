import { useState } from 'react';
import { useSocket } from '../../core/socket/SocketContext.jsx';
import { useSessionActions, useSessionSelector } from '../../core/session/SessionContext.jsx';
import CardFrame from '../../ui/CardFrame.jsx';
import VipPrivateRoverAccessCard from './VipPrivateRoverAccessCard.jsx';

export default function AccessPanel() {
  const socket = useSocket();
  const session = useSessionSelector(state => state.session);
  const { requestPrivateRoverAccess } = useSessionActions();
  const [message, setMessage] = useState('');
  const [expanded, setExpanded] = useState(true);
  const catalog = session?.access || [];
  const granted = catalog.filter(p => session.permissions[p.key]);
  const missing = catalog.filter(p => !session.permissions[p.key]);
  const row = p => <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{p.label}</p>
    <p className="text-xs text-slate-400">{p.description}</p></div>;
  return <section className="grid content-start gap-1">
    <CardFrame title="Request access" meta={missing.length} bodyClassName="grid gap-0.5 p-0.5">
      {missing.map(p => <div key={p.key} className="surface flex items-center gap-1 p-1">
        {row(p)}<button className="button-dark text-xs" disabled={p.request === 'pending'}
          onClick={() => socket.emit('access:request', { key:p.key }, result => setMessage(result.error || `Requested: ${p.label}`))}>
          {p.request === 'pending' ? 'Pending' : p.request === 'declined' ? 'Request again' : 'Request'}
        </button></div>)}
      {!missing.length && <p className="p-1 text-sm text-slate-400">You have all available permissions.</p>}
      {message && <p className="p-1 text-sm" role="status">{message}</p>}
    </CardFrame>
    <CardFrame title="Your permissions" meta={granted.length} actions={<button className="button-dark text-xs"
      aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? 'Collapse' : 'Expand'}</button>}>
      {expanded && <div className="grid max-h-[65dvh] gap-0.5 overflow-y-auto p-0.5">
        {granted.map(p => <div key={p.key} className="surface p-1">{row(p)}</div>)}
      </div>}
    </CardFrame>
    <VipPrivateRoverAccessCard requestableRovers={session?.privateRoverAccess?.requestableRovers || []}
      pendingRequests={session?.privateRoverAccess?.pendingRequests || []} requestPrivateRoverAccess={requestPrivateRoverAccess} onMessage={setMessage} fullWidth />
  </section>;
}
