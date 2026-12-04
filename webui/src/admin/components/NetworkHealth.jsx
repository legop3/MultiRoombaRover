import { useEffect, useState } from 'react';
import CardFrame from '../../components/CardFrame/index.jsx';

const time = ts => new Date(ts).toLocaleTimeString();
const rate = n => n == null ? '—' : n.toFixed(1);

function Timeline({ samples, capacity, events }) {
  if (!samples.length) return <p>Waiting for the first measurement…</p>;
  const max = Math.max(capacity, ...samples.map(s => s.mbps || 0));
  const start = samples[0].ts;
  const span = Math.max(1000, samples.at(-1).ts - start);
  const x = s => 5 + (s.ts - start) / span * 990;
  const y = value => 85 - value / max * 78;
  let path = '';
  samples.forEach((s, i) => {
    if (s.mbps != null) path += (samples[i - 1]?.mbps == null ? 'M' : 'L') + x(s) + ',' + y(s.mbps) + ' ';
  });
  return <figure>
    <svg viewBox="0 0 1000 104" className="w-full rounded bg-black/30" role="img" aria-label="WAN upload over time with viewer interruptions">
      <line x1="0" x2="1000" y1={y(capacity * 0.85)} y2={y(capacity * 0.85)} stroke="#fbbf24" strokeDasharray="6 5" />
      <path d={path} fill="none" stroke="#38bdf8" strokeWidth="2" />
      {events.filter(e => (e.kind === 'drop' || e.kind === 'stall') && e.ts >= start && e.ts <= samples.at(-1).ts).map((e, i) => <circle key={i} cx={x(e)} cy="95" r="4" fill="#fb7185"><title>{time(e.ts)} · {e.kind} {e.source} {e.reason}</title></circle>)}
    </svg>
    <figcaption className="flex flex-wrap justify-between gap-2 text-xs text-slate-400"><span>{time(start)}</span><span>Upload · dashed line at 85% · red marks viewer interruptions</span><span>{time(samples.at(-1).ts)}</span></figcaption>
  </figure>;
}

export default function NetworkHealth({ socket }) {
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
  return <CardFrame title="Network health" meta={online ? 'WAN upload' : 'Server disconnected'} bodyClassName="space-y-2 p-2 text-sm">
    {!data ? <p>Waiting for server…</p> : !data.enabled ? <p>Network monitoring is disabled. Enable Network health in Configuration.</p> : <>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <strong className="text-lg">{rate(last?.mbps)} / {data.capacity} Mbps</strong>
        <span>{last?.mbps != null ? Math.round(last.mbps / data.capacity * 100) + '% used · ' : ''}{last?.viewers || 0} live viewers</span>
        <span className="text-slate-400">{last && time(last.ts)}</span>
      </div>
      {last?.error && <p className="text-amber-300">{last.error}</p>}
      <label className="flex flex-wrap items-center gap-2">Timeline
        <select className="input-dark" value={incident?.id || ''} onChange={e => select(Number(e.target.value) || null)}>
          <option value="">Live · last 30 minutes</option>
          {data.incidents.map(i => <option key={i.id} value={i.id}>{new Date(i.start).toLocaleString()} · {i.title}</option>)}
        </select>
      </label>
      <Timeline events={markers} samples={incident?.timeline || data.samples} capacity={incident?.capacity || data.capacity} />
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
