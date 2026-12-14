import { useEffect, useState } from 'react';
import { useSocket } from '../context/SocketContext.jsx';
import CardFrame from '../components/CardFrame/index.jsx';
import { emitIdentityAdmin } from './identityDatabaseApi.js';

export default function UserAccessPanel() {
  const socket = useSocket();
  const [view, setView] = useState('Users');
  const [query, setQuery] = useState('');
  const [userId, setUserId] = useState('');
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    setData(null);
    emitIdentityAdmin(socket, 'access:admin', { query, userId }).then(result => {
      if (active) setData(result);
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [socket, query, userId, revision]);
  useEffect(() => {
    const refresh = () => setRevision(n => n + 1);
    socket.on('access:changed', refresh);
    socket.on('connect', refresh);
    return () => { socket.off('access:changed', refresh); socket.off('connect', refresh); };
  }, [socket]);
  async function change(event, payload) {
    try {
      await emitIdentityAdmin(socket, event, payload);
      setError('');
    } catch (err) { setError(err.message); }
  }
  return <CardFrame title="Users" bodyClassName="space-y-2 p-2">
    <div className="flex gap-1">{['Users','Requests','Defaults'].map(name =>
      <button className="button-dark" key={name} aria-pressed={name === view} onClick={() => setView(name)}>{name}</button>)}</div>
    {error && <p role="alert">{error}</p>}
    {view === 'Users' && <div className="flex flex-wrap gap-1">
      <input type="search" className="field-input" aria-label="Search users" placeholder="Search users" value={query} onChange={e => { setQuery(e.target.value); setUserId(''); }} />
      <select className="field-input" aria-label="User" value={userId} onChange={e => setUserId(e.target.value)}>
        <option value="">Select a user</option>{data?.users.map(u => <option key={u.id} value={u.id}>{u.nickname || 'Unknown'} · {u.id}</option>)}
      </select></div>}
    {view === 'Requests' && data && (data.requests.length ? data.requests.map(r =>
      <div key={r.userId + r.key} className="surface flex items-center gap-2 p-1">
        <span>{r.nickname || r.userId} · {data.permissions.find(p => p.key === r.key)?.label}</span>
        <button className="button-dark" onClick={() => change('access:approve', r)}>Approve</button>
        <button className="button-dark" onClick={() => change('access:decline',r)}>Decline</button>
      </div>) : <p>No pending requests.</p>)}
    {(view === 'Defaults' || (view === 'Users' && userId)) && data?.permissions.map(p =>
      <label key={p.key} className="surface flex items-center justify-between gap-2 p-1">{p.label}
        {view === 'Defaults' ? <input type="checkbox" checked={p.defaultEnabled} onChange={e => change('access:default',{key:p.key,enabled:e.target.checked})} /> :
        <select className="field-input" value={p.override === null ? 'default' : String(p.override)}
          onChange={e => change('access:set',{userId,key:p.key,enabled:e.target.value === 'default' ? null : e.target.value === 'true'})}>
          <option value="default">Use default ({p.defaultEnabled ? 'allowed' : 'denied'})</option><option value="true">Allow</option><option value="false">Deny</option>
        </select>}</label>)}
  </CardFrame>;
}
