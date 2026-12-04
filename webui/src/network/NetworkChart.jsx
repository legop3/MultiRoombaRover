import { useEffect, useId, useRef, useState } from 'react';

const BLUE = '#489fff';
const PURPLE = '#b78aff';
const GREEN = '#54d3a0';
const FONT = 'Inter, system-ui, sans-serif';
const eventStyles = {
  switch: { label: 'Switch', color: '#ff9d32' },
  startFailed: { label: 'Start failed', color: '#ff6950' },
  timeout: { label: 'Timeout', color: '#ff6040' },
  join: { label: 'Join', color: '#aaff00' },
  leave: { label: 'Leave', color: '#ffffff' },
  unknown: { label: 'End?', color: '#9aa1ad' },
  drop: { label: 'Drop', color: '#ff3838' },
  stall: { label: 'Stall', color: '#ffbb00' },
  back: { label: 'Back', color: '#00dfff' },
};
const minute = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });
let ruler;
function textWidth(value, size, weight = 500) {
  ruler ??= document.createElement('canvas').getContext('2d');
  ruler.font = weight + ' ' + size + 'px ' + FONT;
  return ruler.measureText(value).width;
}

function uploadPaths(samples, x, y, bottom) {
  const paths = [];
  let points = [], first, last;
  function finish() {
    if (!points.length) return;
    const line = points.join(' ');
    paths.push({ line, area: line + ' L' + last + ',' + bottom + ' H' + first + ' Z' });
    points = [];
  }
  for (const sample of samples) {
    if (!Number.isFinite(sample.mbps)) { finish(); continue; }
    last = x(sample.ts).toFixed(1);
    if (!points.length) first = last;
    points.push((points.length ? 'L' : 'M') + last + ',' + y(sample.mbps).toFixed(1));
  }
  finish();
  return paths;
}

// All rows share a timestamp axis; PTZ readers are separate from other WebRTC readers.
const lanes = [
  { label: 'Socket.IO', color: PURPLE },
  { label: 'WebRTC', color: '#58d5ee' },
  { label: 'PTZ', color: GREEN },
];
// Online-users timeline rendered as a same-styled row first; its content is drawn separately.
const usersLane = { label: 'WAN tabs', color: PURPLE, users: true };
const orderedLanes = [usersLane, ...lanes];

function chartEvent(e) {
  if (e.kind.includes(':')) {
    const [media, kind] = e.kind.split(':');
    if (['webrtc', 'ptz', 'audio', 'video'].includes(media) && eventStyles[kind]) return { ...e, lane: media === 'ptz' ? 2 : 1, kind };
    return null;
  }
  if (e.kind === 'startFailed') return { ...e, lane: e.source === 'ptz-camera' ? 2 : 1 };
  if (e.kind === 'switch') return { ...e, lane: 1 };
  if (e.kind === 'stall' || e.kind === 'resume') return { ...e, lane: e.source === 'ptz-camera' ? 2 : 1, kind: e.kind === 'resume' ? 'back' : 'stall' };
  let kind = { connect: 'join', reconnect: 'back', drop: 'drop' }[e.kind];
  if (e.kind === 'drop' && e.reason === 'ping timeout') kind = 'timeout';
  if (e.kind === 'close') kind = ['Page exited', 'Planned closure', 'client namespace disconnect', 'server namespace disconnect', 'server shutting down'].includes(e.reason) ? 'leave' : 'unknown';
  return kind ? { ...e, lane: 0, kind } : null;
}

function Timeline({ width, height, samples: history, events, capacity, status, incidents, minutes = 30 }) {
  const clip = useId();
  const compact = width < 580;
  const inset = 4;
  const left = inset, right = width - inset;
  const head = compact ? 27 : 36;
  const top = head + 6;
  const latest = history.at(-1);
  const end = latest?.ts ?? Date.now(), start = end - minutes * 60000;
  const samples = history.filter(s => s.ts >= start);
  const x = ts => left + (ts - start) / (minutes * 60000) * (right - left);
  const flagFont = compact ? 15 : 19;
  const flagRow = flagFont + 7;
  // Reserve space inside each band for its label, including on narrow displays.
  const labelFont = flagFont + 4;
  const flags = [], lastGroup = new Map();
  const confirmed = new Set(events.filter(e => e.kind === 'drop').map(e => e.tab + ':' + e.ts));
  const switches = new Map();
  for (const e of events) {
    if (e.kind !== 'switch') continue;
    if (!switches.has(e.tab)) switches.set(e.tab, []);
    switches.get(e.tab).push(e);
  }
  for (const e of events.filter(e => e.ts >= start && e.ts <= end).sort((a,b) => a.ts-b.ts)) {
    if (e.kind === 'close' && confirmed.has(e.tab + ':' + e.ts)) continue;
    const item = chartEvent(e);
    if (!item) continue;
    // Fold only the two expected lifecycle changes into this tab's rover switch.
    // Failure or unknown end markers remain independent even in the same second.
    const change = item.lane === 1 && switches.get(e.tab)?.findLast(sw => Math.abs(sw.ts-e.ts) <= 10000 &&
      ((item.kind === 'join' && item.source === sw.source) || (item.kind === 'leave' && item.source === sw.reason)));
    const key = change ? 'switch:' + change.tab + ':' + change.ts
      : item.kind === 'switch' ? 'switch:' + e.tab + ':' + e.ts : JSON.stringify([item.tab, item.lane, item.kind, item.source]);
    const display = change ? { ...change, lane: 1 } : item;
    let group = lastGroup.get(key);
    if (!group || e.ts-group.ts > 10000) {
      group = { ...display, events: [] };
      lastGroup.set(key, group);
      flags.push(group);
    }
    group.events.push(item);
  }
  const attendance = [];
  const attendanceEdges = [];
  const onlineFont = compact ? 15 : 18;
  for (const sample of samples) {
    if (sample.connected == null || sample.connected === attendance.at(-1)?.count) continue;
    const count = sample.connected;
    const w = textWidth(String(count), onlineFont, 650) + 8;
    const lx = Math.max(left, Math.min(x(sample.ts), right-w));
    let track = attendanceEdges.findIndex(edge => edge + 2 <= lx);
    if (track < 0) track = attendanceEdges.length;
    attendanceEdges[track] = lx + w;
    attendance.push({ ts: sample.ts, count, lx, track, w });
  }
  const peakTabs = Math.max(1, ...attendance.map(a => a.count));
  let traceTop = top;
  const bands = [];
  const rowLeft = inset;
  // Empty rows still need to fit the label; flag stacking can only make rows taller.
  const minRowHeight = labelFont + 8;
  for (let lane = 0; lane < orderedLanes.length; lane++) {
    const def = orderedLanes[lane];
    // Users row has no flags; flag lanes are shifted by the Users row at the front.
    const flagLane = def.users ? -1 : lane - 1;
    const bandTop = traceTop;
    const flagTop = traceTop + minRowHeight;
    const edges = [];
    for (const f of flags.filter(f => !def.users && f.lane === flagLane)) {
      const actor = (f.name || 'Tab') + '·' + (f.tab || '').slice(-4);
      const target = f.kind === 'switch' ? f.reason + ' → ' + f.source : f.source;
      f.text = [eventStyles[f.kind].label, actor, target].filter(Boolean).join(' ') +
        (f.kind !== 'switch' && f.events.length > 1 ? ' ×' + f.events.length : '');
      f.width = Math.min(right-left, Math.ceil(textWidth(f.text,flagFont,650)) + 8);
      f.left = Math.max(left, Math.min(right-f.width,x(f.ts)-f.width/2));
      let track = edges.findIndex(edge => edge + 2 <= f.left);
      if (track < 0) track = edges.length;
      edges[track] = f.left + f.width;
      f.top = flagTop + track * flagRow;
    }
    const bandBottom = Math.max(bandTop + minRowHeight, flagTop + (def.users ? attendanceEdges.length * (onlineFont+5) + 15 : edges.length * flagRow) + 2);
    bands.push({ ...def, top: bandTop, bottom: bandBottom });
    traceTop = bandBottom + 4;
  }
  // Give stacked events room to grow on busy displays.
  height = Math.max(height, traceTop + 110);
  const bottom = height - 36;
  const max = Math.max(capacity, 0.01);
  // Upload scaling is independent of row layout so taller rows can't shrink the mbps chart.
  const y = value => bottom - Math.min(max, Math.max(0, value)) / max * (bottom - top);
  const path = uploadPaths(samples, x, y, bottom);
  const ticks = [0, .25, .5, .75, 1].map(f => +(f * max).toPrecision(4));
  const usersBand = bands[0];
  const userTop = usersBand.top, userBottom = usersBand.bottom;
  const timeFont = compact ? 15 : 19;
  const liveTimeWidth = textWidth(clock.format(end), timeFont);
  const timeStep = (minutes === 5 ? 1 : minutes === 15 ? 3 : 5) * (compact ? 2 : 1) * 60000;
  const times = [];
  for (let t = Math.ceil(start / timeStep) * timeStep; t <= end; t += timeStep) times.push(t);
  const metrics = [
    { label: 'Mbps', value: (latest?.mbps?.toFixed(1) ?? '—') + '/' + capacity, color: BLUE },
    { label: 'tabs', value: latest?.connected ?? '—', color: PURPLE },
    { label: 'WebRTC', value: latest?.ptzStreams == null ? '—' : latest.videoStreams + latest.audioStreams - latest.ptzStreams, color: lanes[1].color },
    { label: 'PTZ', value: latest?.ptzStreams ?? '—', color: GREEN },
  ];
  const metricWidth = (width - 42) / metrics.length;
  const valueSize = compact ? 16 : 25;
  const issue = status === 'Monitoring' ? '' : status;
  const statusSize = compact ? 16 : 22;
  return <svg width="100%" style={{ minHeight: height }} viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label={status + '. ' + metrics.map(m => m.value + ' ' + m.label).join(', ')}
    fontFamily={FONT}>
    <defs><clipPath id={clip}><rect x={rowLeft} y={top} width={right-rowLeft} height={bottom-top}/></clipPath></defs>
    {metrics.map(({label,value,color}, i) => <g key={label} transform={`translate(${inset + i * metricWidth},0)`}>
      <text y={valueSize+2} fontWeight="650" fontSize={valueSize} fill={color}
        textLength={textWidth(value+' '+label,valueSize,650) > metricWidth-4 ? metricWidth-4 : undefined} lengthAdjust="spacingAndGlyphs">{value} {label}</text>
    </g>)}
    <g clipPath={`url(#${clip})`}>
      {/* Upload fill rendered first so it stays underneath everything. */}
      {path.map((p,i) => <path key={i} d={p.area} fill={BLUE} opacity=".23"/>)}
      {/* Row backgrounds render underneath everything else so existing timeline appearance is preserved. */}
      {bands.map(band => <g key={band.label}>
        <rect x={rowLeft} y={band.top} width={right-rowLeft} height={band.bottom-band.top} fill={band.color} opacity=".16"/>
        <path d={`M${rowLeft} ${band.top}H${right} M${rowLeft} ${band.bottom}H${right}`} stroke={band.color} strokeWidth="2"/>
      </g>)}
      {attendance.map(({ts,count},i) => <rect key={ts} x={x(ts)} y={userTop} height={userBottom-userTop}
        width={Math.max(0,x(attendance[i+1]?.ts ?? end)-x(ts))} fill={PURPLE} opacity={count ? .05 + .035*(i%2) : 0}/>)}
      {incidents.map(i => <rect key={i.id} x={x(i.start)} y={top} height={bottom-top}
        width={Math.max(0,x(i.ended ?? end)-x(i.start))} fill={i.impact ? '#ff6761' : '#ffbb49'} opacity=".07"/>)}
      {times.map(t => <path key={t} d={`M${x(t)} ${top}V${bottom}`} stroke="#323232"/>)}
      {ticks.map(t => <path key={t} d={`M${left} ${y(t)}H${right}`} stroke="#393939"/>)}
      <path d={`M${left} ${y(capacity * .85)}H${right}`} stroke="#cd993e" strokeWidth="2" strokeDasharray="10 6" opacity=".8">
        <title>Upload warning at 85% capacity</title>
      </path>
      <text x={(left+right)/2} y={y(capacity*.85)-4} textAnchor="middle" fontSize={compact ? 14 : 18} fill="#deb45c">85%</text>
      {attendance.map(({ts,count,lx,w,track}, i) => {
        const px = x(ts), next = attendance[i+1];
        const level = n => userBottom - 2 - 12*n/peakTabs;
        const by = userTop + minRowHeight + track*(onlineFont+5);
        return <g key={ts}>
          <path d={`M${px} ${level(count)}H${next ? x(next.ts) : right}${next ? 'V'+level(next.count) : ''}`} stroke={PURPLE} strokeWidth="3" fill="none"/>
          <rect x={lx} y={by} width={w} height={onlineFont+4} fill="#331b47"/>
          <text x={lx+4} y={by+onlineFont} fontSize={onlineFont} fontWeight="650" fill={PURPLE}>{count}</text>
        </g>;
      })}
      {flags.map(f => {
        const base = f.top + flagRow;
        return <g key={JSON.stringify([f.tab,f.lane,f.kind,f.source,f.ts])}><title>{f.events.map(e => [clock.format(e.ts), f.text, e.source, e.reason].filter(Boolean).join(' · ')).join('\n')}</title>
          {f.events.map((event, i) => {
            const anchor = x(event.ts);
            const tip = bottom - 4;
            const color = eventStyles[event.kind].color;
            return <g key={i}><path d={`M${Math.max(f.left,Math.min(anchor,f.left+f.width))} ${base} L${anchor} ${tip}`}
              stroke={color} strokeWidth={compact ? 3 : 4} opacity={i === 0 ? 1 : .55} strokeDasharray="11 6"/>
              <circle cx={anchor} cy={tip} r={i === 0 ? 5 : 3} fill={color}/></g>;
          })}
        </g>;
      })}
      {flags.map(f => <g key={JSON.stringify([f.tab,f.lane,f.kind,f.source,f.ts])}>
        <title>{f.events.map(e => [clock.format(e.ts), eventStyles[e.kind].label, e.source, e.reason].filter(Boolean).join(' · ')).join('\n')}</title>
        <rect x={f.left} y={f.top} width={f.width} height={flagRow-2} rx="2" fill={eventStyles[f.kind].color}/>
        <text x={f.left+4} y={f.top+flagFont} fontWeight="650" fontSize={flagFont} textLength={textWidth(f.text,flagFont,650)>f.width-8 ? f.width-8 : undefined} lengthAdjust="spacingAndGlyphs" fill="#080808">{f.text}</text>
      </g>)}
    </g>
    {issue && <text x={right} y={bottom-8} textAnchor="end" fill="#ffd379" stroke="black" strokeWidth="4" paintOrder="stroke" fontSize={statusSize}
      textLength={textWidth(issue,statusSize)>right-left ? right-left : undefined} lengthAdjust="spacingAndGlyphs">{issue}</text>}
    {ticks.map(t => <text key={t} x={(left+right)/2} y={y(t)+4} textAnchor="middle" fill="#aab3bd" fontSize={compact ? 15 : 19}>{t}</text>)}
    {bands.map(band => <text key={band.label} x={rowLeft+4} y={band.top+labelFont+2}
      textAnchor="start" fontSize={labelFont} fontWeight="700" fill={band.color} stroke="#080808" strokeWidth="3" paintOrder="stroke">{band.label}</text>)}
    {times.filter(t => x(t) - textWidth(minute.format(t),timeFont)/2 >= inset && x(t) + textWidth(minute.format(t),timeFont)/2 < right-liveTimeWidth-8).map(t => <text key={t} x={x(t)} y={bottom+22} textAnchor="middle" fill="#aab3bd" fontSize={compact ? 15 : 19}>{minute.format(t)}</text>)}
    <text x={right} y={bottom+22} textAnchor="end" fill="#ddd" fontSize={compact ? 15 : 19}>{clock.format(end)}</text>
    {/* Upload line rendered last so it draws overtop of everything. */}
    <g clipPath={`url(#${clip})`}>{path.map((p,i) => <path key={i} d={p.line} stroke={BLUE} strokeWidth="4" strokeLinejoin="round" fill="none"/>)}</g>
  </svg>;
}

export default function NetworkChart(props) {
  const frame = useRef(null);
  const [size,setSize] = useState(null);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const {width,height} = entry.contentRect;
      // Keep flags legible on wall displays as well as at laptop and phone sizes.
      const scale = Math.max(1, Math.min(width / 1024, height / 600));
      setSize({ width: width / scale, height: height / scale });
    });
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  return <figure ref={frame} className="m-0 overflow-y-auto h-full min-h-[360px] w-full bg-black">
    {size?.width > 0 && size.height > 0 && <Timeline {...size} {...props}/>}
  </figure>;
}
