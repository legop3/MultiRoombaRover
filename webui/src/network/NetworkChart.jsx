import { useEffect, useId, useRef, useState } from 'react';
import { FaDoorOpen, FaLink, FaPause, FaPlay, FaQuestionCircle, FaUnlink } from 'react-icons/fa';

const WINDOW = 30 * 60_000;
const BLUE = '#489fff';
const PURPLE = '#b78aff';
const GREEN = '#54d3a0';
const FONT = 'Inter, system-ui, sans-serif';
const eventStyles = {
  exit: { label: 'Page exit', color: '#b3bbc5', Icon: FaDoorOpen },
  planned: { label: 'Planned close', color: '#bdc6cd', Icon: FaDoorOpen },
  unknown: { label: 'Unconfirmed close', color: '#dfa477', Icon: FaQuestionCircle },
  drop: { label: 'Disconnected', color: '#ff6761', Icon: FaUnlink },
  stall: { label: 'Video stall', color: '#ffbb49', Icon: FaPause },
  reconnect: { label: 'Reconnected', color: '#59d78c', Icon: FaLink },
  resume: { label: 'Resumed', color: '#55cdd6', Icon: FaPlay },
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

// Bundle nearby timestamps within a flag's footprint. Place newest first so a
// burst at the live edge owns its timestamp even when the label must extend left.
function placeFlags(events, x, left, right, fullWidth) {
  const groups = [];
  const compactWidth = Math.min(54, right - left);
  const visible = events.filter(e => eventStyles[e.kind] && x(e.ts) >= left && x(e.ts) <= right)
    .sort((a, b) => b.ts - a.ts);
  for (const event of visible) {
    const anchor = x(event.ts);
    const badgeLeft = Math.max(left, Math.min(anchor - compactWidth / 2, right - compactWidth));
    let group = groups.at(-1);
    if (!group || badgeLeft + compactWidth + 3 <= group.left) {
      group = { ts: event.ts, left: badgeLeft, width: compactWidth, counts: new Map(), events: [] };
      groups.push(group);
    }
    group.events.push(event);
    group.counts.set(event.kind, (group.counts.get(event.kind) || 0) + 1);
  }
  // Reserve a compact icon/count at every burst first. Expand into unused space
  // only after all positions are known, so a long label cannot swallow other bursts.
  groups.forEach((group, i) => {
    const minLeft = groups[i+1] ? groups[i+1].left + compactWidth + 3 : left;
    const maxRight = groups[i-1] ? groups[i-1].left - 3 : right;
    group.width = Math.min(fullWidth, maxRight - minLeft);
    group.left = Math.max(minLeft, Math.min(group.left, maxRight - group.width));
  });
  return groups;
}

function Timeline({ width, height, samples, events, capacity, status, incidents }) {
  const clip = useId();
  const compact = width < 580;
  const inset = 4;
  const left = inset + (compact ? 30 : 42), right = width - inset;
  const short = height < 480;
  const head = short ? 68 : compact ? 90 : 108;
  const bottom = height - 36;
  const top = head + 6;
  const latest = samples.at(-1);
  const end = latest?.ts ?? Date.now(), start = end - WINDOW;
  const x = ts => left + (ts - start) / WINDOW * (right - left);
  const flagFont = compact ? 16 : 20;
  const flagRow = short ? 20 : flagFont + 8;
  const flagWidth = Math.min(right-left, Math.ceil(textWidth('99 Unconfirmed close', flagFont, 650)) + 32);
  // A returning page can retrospectively confirm an earlier ambiguous closure.
  const confirmed = new Set(events.filter(e => e.kind === 'drop').map(e => e.tab + ':' + e.ts));
  const plottedEvents = events.filter(e => !(e.kind === 'close' && confirmed.has(e.tab + ':' + e.ts))).map(e => e.kind !== 'close' ? e : {
    ...e, kind: e.reason === 'Page exited' ? 'exit'
      : ['Planned closure', 'client namespace disconnect', 'server namespace disconnect', 'server shutting down'].includes(e.reason) ? 'planned' : 'unknown',
  });
  const flags = placeFlags(plottedEvents, x, left, right, flagWidth);
  const rows = Math.max(0, ...flags.map(f => f.counts.size));
  const flagHeight = rows * flagRow;
  const traceTop = top + (short ? 20 : 30) + flagHeight;
  const max = Math.max(capacity, 0.01);
  const y = value => bottom - Math.min(max, Math.max(0, value)) / max * (bottom - traceTop);
  const path = uploadPaths(samples, x, y, bottom);
  const ticks = [0, .25, .5, .75, 1].map(f => +(f * max).toPrecision(4));
  const attendance = [];
  let lastCount;
  for (const s of samples) {
    if (s.connected !== lastCount) {
      attendance.push({ ts: s.ts, count: s.connected, before: lastCount });
      lastCount = s.connected;
    }
  }
  let labelBoundary = left;
  const timeFont = compact ? 15 : 19;
  const liveTimeWidth = textWidth(clock.format(end), timeFont);
  const timeStep = width < 650 ? 10 * 60000 : 5 * 60000;
  const times = [];
  for (let t = Math.ceil(start / timeStep) * timeStep; t <= end; t += timeStep) times.push(t);
  const metrics = [
    { label: 'WAN upload', value: latest?.mbps?.toFixed(1) ?? '—', color: BLUE },
    { label: 'WAN users', value: latest?.connected ?? '—', color: PURPLE },
    { label: 'Video streams', value: latest?.videoStreams ?? '—', color: '#58d5ee' },
    { label: 'Audio only', value: latest?.audioStreams ?? '—', color: GREEN },
  ];
  const metricWidth = (width - 2 * inset) / metrics.length;
  const valueSize = Math.min(short ? 34 : 62, Math.floor(metricWidth * .45));
  const issue = status === 'Monitoring' ? '' : status;
  const statusSize = compact ? 16 : 22;
  return <svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label={`Network health. ${status}. Upload ${metrics[0].value} Mbps. ${metrics[1].value} online. ${metrics[2].value} video streams, ${metrics[3].value} audio streams.`}
    style={{ fontFamily: FONT, fontVariantNumeric: 'tabular-nums' }}>
    <defs><clipPath id={clip}><rect x={left} y={top} width={right-left} height={bottom-top}/></clipPath></defs>
    {metrics.map(({label,value,color}, i) => <g key={label} transform={`translate(${inset + i * metricWidth},0)`}>
      <text y={compact ? 16 : 22} fontSize={compact ? 14 : 21} fill="#d3d9df">{label}</text>
      <text y={(compact ? 18 : 24) + valueSize} fontWeight="650" fontSize={valueSize} fill={color}
        textLength={textWidth(String(value),valueSize,650) > metricWidth - 4 ? metricWidth - 4 : undefined} lengthAdjust="spacingAndGlyphs">{value}</text>
      {i === 0 && !short && <text y={head-2} fontSize={compact ? 14 : 18} fill="#b6c7da">/ {capacity} Mbps</text>}
    </g>)}
    <g clipPath={`url(#${clip})`}>
      {attendance.map(({ts,count},i) => <rect key={ts} x={x(ts)} y={top} height={bottom-top}
        width={Math.max(0,x(attendance[i+1]?.ts ?? end)-x(ts))} fill={PURPLE} opacity={count ? .05 + .035*(i%2) : 0}/>)}
      {incidents.map(i => <rect key={i.id} x={x(i.start)} y={top} height={bottom-top}
        width={Math.max(0,x(i.ended ?? end)-x(i.start))} fill={i.impact ? '#ff6761' : '#ffbb49'} opacity=".07"/>)}
      {times.map(t => <path key={t} d={`M${x(t)} ${top}V${bottom}`} stroke="#323232"/>)}
      {ticks.map(t => <path key={t} d={`M${left} ${y(t)}H${right}`} stroke="#393939"/>)}
      <path d={`M${left} ${y(capacity * .85)}H${right}`} stroke="#cd993e" strokeWidth="2" strokeDasharray="10 6" opacity=".8">
        <title>Upload warning at 85% capacity</title>
      </path>
      <text x={left+4} y={y(capacity*.85)-4} fontSize={compact ? 14 : 18} fill="#deb45c">85%</text>
      {path.map((p,i) => <g key={i}><path d={p.area} fill={BLUE} opacity=".23"/><path d={p.line} stroke={BLUE} strokeWidth="4" strokeLinejoin="round" fill="none"/></g>)}
      {attendance.map(({ts,count,before}) => {
        if (count == null) return null;
        const px = x(ts), label = before == null ? count + ' online' : before + ' → ' + count;
        const w = textWidth(label,compact ? 16 : 21,650) + 12;
        const lx = Math.max(left, Math.min(px,right-w));
        const show = lx >= labelBoundary;
        if (show) labelBoundary = lx + w + 4;
        return <g key={ts}><path d={`M${px} ${top}V${bottom}`} stroke={PURPLE} opacity=".45" strokeWidth="2" strokeDasharray="8 6"/>
          {show && <g><rect x={lx} y={top} width={w} height={short ? 20 : 27} fill="#331b47"/><text x={lx+6} y={top+(short ? 16 : 21)} fontSize={short ? 15 : compact ? 16 : 21} fontWeight="650" fill={PURPLE}>{label}</text></g>}
        </g>;
      })}
      {flags.map(f => {
        const by = traceTop - 3 - f.counts.size * flagRow;
        const base = by + flagRow * f.counts.size;
        return <g key={f.ts}><title>{f.events.map(e => [clock.format(e.ts), eventStyles[e.kind].label, e.source, e.reason, e.tab].filter(Boolean).join(' · ')).join('\n')}</title>
          {f.events.map((event, i) => {
            const anchor = x(event.ts);
            // Nearest observations may be irregular after a poll timeout.
            let low = 0, high = samples.length;
            while (low < high) {
              const mid = (low + high) >>> 1;
              if (samples[mid].ts < event.ts) low = mid + 1;
              else high = mid;
            }
            const after = samples[low], before = samples[low-1];
            const sample = !before || (after && after.ts-event.ts < event.ts-before.ts) ? after : before;
            const tip = sample?.mbps == null ? bottom : y(sample.mbps);
            const color = eventStyles[event.kind].color;
            return <g key={i}><path d={`M${Math.max(f.left,Math.min(anchor,f.left+f.width))} ${base} L${anchor} ${tip}`}
              stroke={color} strokeWidth={compact ? 3 : 4} opacity={i === 0 ? 1 : .55} strokeDasharray="11 6"/>
              <circle cx={anchor} cy={tip} r={i === 0 ? 5 : 3} fill={color}/></g>;
          })}
          {Array.from(f.counts, ([kind,n],i) => {
            const {color,Icon,label} = eventStyles[kind], row = by + i*flagRow;
            return <g key={kind}><rect x={f.left} y={row} width={f.width} height={flagRow-1} fill={color}/>
              <Icon x={f.left+5} y={row+4} width={flagRow-8} height={flagRow-8} color="#101010"/>
              <text x={f.left+flagRow+2} y={row+flagRow-6} fontWeight="650" fontSize={short ? 15 : flagFont} fill="#101010">{n}{textWidth(n + ' ' + label, short ? 15 : flagFont, 650) + flagRow + 6 <= f.width ? ' ' + label : ''}</text></g>;
          })}
        </g>;
      })}
    </g>
    {issue && <text x={right} y={bottom-8} textAnchor="end" fill="#ffd379" stroke="black" strokeWidth="4" paintOrder="stroke" fontSize={statusSize}
      textLength={textWidth(issue,statusSize)>right-left ? right-left : undefined} lengthAdjust="spacingAndGlyphs">{issue}</text>}
    {ticks.map(t => <text key={t} x={left-6} y={y(t)+4} textAnchor="end" fill="#aab3bd" fontSize={compact ? 15 : 19}>{t}</text>)}
    {times.filter(t => x(t) - textWidth(minute.format(t),timeFont)/2 >= inset && x(t) + textWidth(minute.format(t),timeFont)/2 < right-liveTimeWidth-8).map(t => <text key={t} x={x(t)} y={bottom+22} textAnchor="middle" fill="#aab3bd" fontSize={compact ? 15 : 19}>{minute.format(t)}</text>)}
    <text x={right} y={bottom+22} textAnchor="end" fill="#ddd" fontSize={compact ? 15 : 19}>{clock.format(end)}</text>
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
  return <figure ref={frame} className="m-0 h-full min-h-[360px] w-full bg-black">
    {size?.width > 0 && size.height > 0 && <Timeline {...size} {...props}/>}
  </figure>;
}
