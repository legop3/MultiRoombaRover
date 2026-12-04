import { useEffect, useState } from 'react';
import CardFrame from '../components/CardFrame/index.jsx';

import NetworkChart from './NetworkChart.jsx';

const time = ts => new Date(ts).toLocaleTimeString();
const rate = n => n == null ? '—' : n.toFixed(1);

export default function NetworkHealth({ socket, spectator = false }) {
  const [data, setData] = useState(null);
  const [selected, select] = useState(() => Number(new URLSearchParams(location.search).get('incident')) || null);
  const [online, setOnline] = useState(socket.connected);
  useEffect(() => {
    function watch() { setOnline(socket.connected); if (socket.connected) socket.emit('network:watch'); }
    function offline() { setOnline(false); }
    function update({ sample, events, incident }) {
      setData(prev => prev && ({ ...prev, samples: [...prev.samples.filter(s => s.ts > sample.ts - 30 * 60_000), sample],
        events: [...prev.events, ...events].slice(-500),
        incidents: incident ? [incident, ...prev.incidents.filter(i => i.id !== incident.id)].slice(0, 50) : prev.incidents }));
    }
    socket.on('network:init', setData);
    socket.on('network:update', update);
    socket.on('network:reset', watch);
    socket.on('connect', watch);
    socket.on('disconnect', offline);
    watch();
    return () => {
      socket.off('network:init', setData); socket.off('network:update', update); socket.off('network:reset', watch);
      socket.off('connect', watch); socket.off('disconnect', offline);
      if (socket.connected) socket.emit('network:leave');
    };
  }, [socket]);
  const last = data?.samples.at(-1);
  const incident = data?.incidents.find(i => i.id === selected);
  const markers = incident?.events || data?.events || [];
  const recentActivity = spectator ? (data?.events || [])
    .filter(event => ['drop', 'stall', 'reconnect', 'resume'].includes(event.kind))
    .sort((a, b) => b.ts - a.ts).slice(0, 5) : [];
  return <CardFrame title="Network health" meta={online ? 'WAN upload' : 'Server disconnected'} bodyClassName="space-y-2 p-2 text-sm">
    {!data ? <p>Waiting for server…</p> : !data.enabled ? <p>Network monitoring is disabled.</p> : <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <strong className="text-lg">{rate(last?.mbps)} / {data.capacity} Mbps</strong>
        <span>{last?.mbps != null ? Math.round(last.mbps / data.capacity * 100) + '% used · ' : ''}{last?.connected ?? '—'} connected · {last?.viewers ?? '—'} live viewers</span>
        <span className="text-slate-400">{last?.measuredAt != null ? 'WAN sampled ' + time(last.measuredAt) : last?.measuredAt === undefined && last ? time(last.ts) : ''}</span>
      </div>
      {last?.error && <p className="text-amber-300">{last.error}</p>}
      {data.incidents[0] && !data.incidents[0].ended && <strong>{data.incidents[0].title}</strong>}
      <NetworkChart samples={incident?.timeline || data.samples} capacity={incident?.capacity || data.capacity}
        events={markers} incidents={data.incidents} onIncident={select} />
      {spectator && <section>
        <h2 className="font-semibold">Recent interruptions and recoveries</h2>
        {recentActivity.length ? <ul>{recentActivity.map((e, index) => <li key={index}>
          {time(e.ts)} · {{ drop: 'Disconnected', stall: 'Video stalled', reconnect: 'Reconnected', resume: 'Playback resumed' }[e.kind]} {e.source} {e.reason}
        </li>)}</ul> : <p>No recent interruptions or recoveries.</p>}
      </section>}
      <label className="flex flex-wrap items-center gap-2">Recent incidents
        <select className="input-dark" value={incident?.id || ''} onChange={e => select(Number(e.target.value) || null)}>
          <option value="">Live timeline</option>
          {data.incidents.map(i => <option key={i.id} value={i.id}>{new Date(i.start).toLocaleString()} · {i.title}</option>)}
        </select>
      </label>
      {(incident || data.incidents[0]) && (() => {
        const i = incident || data.incidents[0];
        return <p><strong>{i.title}</strong> · {i.endReason || 'Active'} · peak {rate(i.peak)} Mbps · {i.affected} affected · {i.recovered} recovered · {i.viewers || 0} peak live viewers {i.sources.length ? '· ' + i.sources.join(', ') : ''}</p>;
      })()}
      <details><summary>Connection and playback observations</summary><ul className="max-h-48 overflow-auto">
        {markers.slice(-60).reverse().map((e, i) => <li key={i}>{time(e.ts)} · {e.kind} {e.source} {e.reason} <span className="text-slate-400">· page {e.tab}</span></li>)}
      </ul></details>
    </>}
  </CardFrame>;
}
