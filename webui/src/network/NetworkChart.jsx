import { useEffect, useRef, useState } from 'react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';

const kinds = {
  drop: { label: 'Disconnect', color: '#fb7185' },
  stall: { label: 'Video stall', color: '#fbbf24' },
  resume: { label: 'Playback resumed', color: '#86efac' },
  reconnect: { label: 'Reconnected', color: '#c4b5fd' },
};
const peoplePaths = uPlot.paths.stepped({ align: 1 });
const grid = { stroke: '#334155', width: 1 };
const localTime = ts => new Date(ts).toLocaleTimeString();

function incidentAt(incidents, ts) {
  return incidents.find(i => i.start <= ts && (i.ended ?? Infinity) >= ts);
}

function drawAnnotations(plot, { incidents, events, capacity }) {
  const ctx = plot.ctx;
  const { left, top, width, height } = plot.bbox;
  const scale = uPlot.pxRatio;
  const at = ts => plot.valToPos(ts / 1000, 'x', true);
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  for (const incident of incidents) {
    const start = Math.max(left, at(incident.start));
    const end = Math.min(left + width, incident.ended ? at(incident.ended) : left + width);
    if (end <= start) continue;
    ctx.fillStyle = incident.impact ? 'rgba(251,113,133,.12)' : 'rgba(251,191,36,.10)';
    ctx.fillRect(start, top, end - start, height);
  }
  ctx.font = 11 * scale + 'px sans-serif';
  for (const [value, label] of [[capacity, 'Capacity'], [capacity * 0.85, 'Warning']]) {
    const y = plot.valToPos(value, 'mbps', true);
    ctx.strokeStyle = '#94a3b8';
    ctx.setLineDash([4 * scale, 5 * scale]);
    ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(left + width, y); ctx.stroke();
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(label + ' ' + Number(value.toFixed(1)), left + 4 * scale, y - 3 * scale);
  }
  // Stack event types at each timestamp; repeated observations get a count.
  const buckets = new Map();
  for (const event of events) {
    if (!kinds[event.kind]) continue;
    const second = Math.floor(event.ts / 1000);
    if (at(event.ts) < left || at(event.ts) > left + width) continue;
    const counts = buckets.get(second) || new Map();
    counts.set(event.kind, (counts.get(event.kind) || 0) + 1);
    buckets.set(second, counts);
  }
  for (const [second, counts] of buckets) {
    let y = top + height - 8 * scale;
    const x = Math.max(left, at(second * 1000));
    for (const [kind, count] of counts) {
      ctx.fillStyle = kinds[kind].color;
      ctx.beginPath(); ctx.arc(x, y, 4 * scale, 0, 2 * Math.PI); ctx.fill();
      if (count > 1) ctx.fillText(String(count), x + 5 * scale, y);
      y -= 12 * scale;
    }
  }
  ctx.restore();
}

export default function NetworkChart({ samples, events, incidents, capacity, onIncident }) {
  const container = useRef(null);
  const plotRef = useRef(null);
  const current = useRef(null);
  const [minutes, setMinutes] = useState(30);
  const [pin, setPin] = useState(null);

  useEffect(() => {
    const node = container.current;
    const size = () => ({ width: Math.max(240, node.clientWidth), height: Math.max(250, Math.min(560, window.innerHeight * 0.5)) });
    const plot = new uPlot({
      ...size(),
      scales: {
        mbps: { range: (_plot, _min, max) => [0, Math.max(capacity, max || 0) * 1.12] },
        people: { range: (_plot, _min, max) => [0, Math.max(2, Math.ceil(max || 0))] },
      },
      axes: [
        { stroke: '#94a3b8', grid },
        { scale: 'mbps', label: 'Upload (Mbps)', size: 42, stroke: '#94a3b8', grid },
        { scale: 'people', label: 'People', side: 1, size: 36, stroke: '#94a3b8', grid: { show: false }, incrs: [1, 2, 5, 10, 20, 50, 100, 500, 1000] },
      ],
      series: [
        {},
        { label: 'Upload', scale: 'mbps', stroke: '#38bdf8', width: 2, value: (_, v) => v == null ? '—' : v.toFixed(1) + ' Mbps' },
        { label: 'Connected', scale: 'people', stroke: '#a78bfa', paths: peoplePaths },
        { label: 'Live viewers', scale: 'people', stroke: '#34d399', paths: peoplePaths },
      ],
      cursor: { drag: { x: false, y: false } },
      hooks: { draw: [chart => { if (current.current?.visible.length) drawAnnotations(chart, current.current); }] },
    }, [[], [], [], []], node);
    function inspect(event) {
      const bounds = plot.over.getBoundingClientRect();
      const ts = plot.posToVal(event.clientX - bounds.left, 'x') * 1000;
      const data = current.current;
      if (!data?.visible.length) return;
      const reading = data.visible[plot.posToIdx(event.clientX - bounds.left)];
      if (!reading) return;
      const incident = incidentAt(data.incidents, ts);
      const nearby = data.events.filter(e => Math.abs(ts - e.ts) <= Math.max(1000, 5 * (plot.scales.x.max - plot.scales.x.min) * 1000 / bounds.width));
      setPin({ reading, nearby });
      if (incident) data.onIncident(incident.id);
    }
    plot.over.addEventListener('click', inspect);
    plotRef.current = plot;
    const observer = new ResizeObserver(() => plot.setSize(size()));
    observer.observe(node);
    return () => {
      observer.disconnect();
      plot.over.removeEventListener('click', inspect);
      plot.destroy();
      plotRef.current = null;
    };
  }, [capacity]);

  useEffect(() => {
    const end = samples.at(-1)?.ts;
    const visible = samples.filter(s => s.ts >= end - minutes * 60000);
    current.current = { visible, events, incidents, capacity, onIncident };
    plotRef.current.setData([
      visible.map(s => s.ts / 1000), visible.map(s => s.mbps),
      visible.map(s => s.connected ?? null), visible.map(s => s.viewers ?? null),
    ]);
  }, [samples, events, incidents, capacity, minutes, onIncident]);

  return <section aria-label="Network activity timeline">
    <div className="flex flex-wrap items-center gap-1">
      {[5, 15, 30].map(n => <button type="button" className={'button-dark ' + (minutes === n ? 'text-sky-300' : '')} aria-pressed={n === minutes} key={n} onClick={() => setMinutes(n)}>{n} min</button>)}
    </div>
    <div ref={container} className="min-w-0 w-full overflow-hidden text-slate-200" />
    <div className="flex flex-wrap gap-x-3 text-xs">{Object.entries(kinds).map(([kind, info]) =>
      <span key={kind}><span style={{ color: info.color }}>●</span> {info.label}</span>)}</div>
    {pin && <div className="surface-muted mt-1 p-1 text-sm">
      {localTime(pin.reading.ts)} · {pin.reading.mbps?.toFixed(1) ?? '—'} Mbps · {pin.reading.connected ?? '—'} connected · {pin.reading.viewers ?? '—'} viewers
      <button className="button-dark ml-1" type="button" onClick={() => setPin(null)}>Unpin</button>
      {pin.nearby.map((e, i) => <div key={i}>{localTime(e.ts)} · {kinds[e.kind]?.label || e.kind} {e.source} {e.reason}</div>)}
    </div>}
  </section>;
}
