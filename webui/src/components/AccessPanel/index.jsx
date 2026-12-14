import { useState } from 'react';
import { useSocket } from '../../context/SocketContext.jsx';
import { useSessionActions, useSessionSelector } from '../../context/SessionContext.jsx';
import CardFrame from '../CardFrame/index.jsx';
import VipPrivateRoverAccessCard from '../vip/VipPrivateRoverAccessCard.jsx';

export default function AccessPanel() {
  const socket = useSocket();
  const session = useSessionSelector(state => state.session);
  const { requestPrivateRoverAccess } = useSessionActions();
  const [message, setMessage] = useState('');
  const permissions = session?.access || [];
  const granted = permissions.filter(p => session.permissions[p.key]);
  return <section className="space-y-2">
    <CardFrame title="Request access" bodyClassName="space-y-1 p-1">
      {permissions.filter(p => !session.permissions[p.key]).map(p => <div key={p.key} className="flex items-center justify-between gap-2">
        <span>{p.label}{p.request === 'declined' && ' · Declined'}</span>
        <button className="button-dark" disabled={p.request === 'pending'} onClick={() =>
          socket.emit('access:request', { key:p.key }, result => setMessage(result.error || 'Request submitted.'))}>{p.request === 'pending' ? 'Pending' : 'Request'}</button>
      </div>)}
    </CardFrame>
    <details className="surface p-1"><summary>Your permissions ({granted.length})</summary>
      <ul className="max-h-40 overflow-auto">{granted.map(p => <li key={p.key}>{p.label}</li>)}</ul></details>
    {message && <p role="status">{message}</p>}
    <VipPrivateRoverAccessCard requestableRovers={session?.privateRoverAccess?.requestableRovers || []}
      pendingRequests={session?.privateRoverAccess?.pendingRequests || []} requestPrivateRoverAccess={requestPrivateRoverAccess} onMessage={setMessage} fullWidth />
  </section>;
}
