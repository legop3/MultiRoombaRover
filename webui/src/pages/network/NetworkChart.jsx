// Network Chart
// Purpose: Draws upload speed over time with the connection events and people online stacked above it.
import { useEffect, useId, useRef, useState } from 'react';
import { eventStyles, PURPLE, lanes, GREEN } from './chartEvents.js';
import { groupEvents, placeAttendance, placeBands, timeWindow } from './chartLayout.js';
import { textWidth, uploadPaths, BLUE, FONT } from './chartDrawing.js';

const minute = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function Timeline({ width, height, samples: history, events, capacity, status, incidents, incident, minutes = 30 }) {
  const clip = useId();
  const compact = width < 580;
  const inset = 4;
  const left = inset, right = width - inset;
  const head = compact ? 27 : 36;
  const top = head + 6;
  const latest = history.at(-1);
  const { start, end, focus } = timeWindow({ history, events, incident, minutes });
  const samples = history.filter(s => s.ts >= start && s.ts <= end);
  const x = ts => left + (ts - start) / (end-start) * (right-left);
  const flagFont = compact ? 13 : 15;
  const flagRow = flagFont + 5;
  // Reserve space inside each band for its label, including on narrow displays.
  const labelFont = flagFont + 4;
  const flags = groupEvents(events, start, end);
  const { attendance, trackCount } = placeAttendance({ samples, x, left, right, labelFont, fontSize: flagFont });
  const { bands, bottom: bandsBottom } = placeBands({ flags, attendance, attendanceTracks: trackCount, x, left, right, top, labelFont, flagFont, flagRow });
  // Give stacked events room to grow on busy displays.
  height = Math.max(height, bandsBottom + 114);
  const bottom = height - 36;
  const max = Math.max(capacity, 0.01);
  // Upload scaling is independent of row layout so taller rows can't shrink the mbps chart.
  const y = value => bottom - Math.min(max, Math.max(0, value)) / max * (bottom - top);
  const path = uploadPaths(samples, x, y, bottom, max);
  const ticks = [0, .25, .5, .75, 1].map(f => +(f * max).toPrecision(4));
  const usersBand = bands[0];
  const userTop = usersBand.top;
  const timeFont = compact ? 15 : 19;
  const liveTimeWidth = textWidth(clock.format(end), timeFont);
  const timeStep = (minutes === 5 ? 1 : minutes === 15 ? 3 : 5) * (compact ? 2 : 1) * 60000;
  const times = [];
  for (let t = Math.ceil(start / timeStep) * timeStep; t <= end; t += timeStep) times.push(t);
  const metrics = [
    { label: 'Mbps', value: (latest?.mbps?.toFixed(1) ?? '-') + '/' + capacity, color: BLUE },
    { label: 'tabs', value: latest?.connected ?? '-', color: PURPLE },
    { label: 'WebRTC', value: latest?.ptzStreams == null ? '-' : latest.videoStreams + latest.audioStreams - latest.ptzStreams, color: lanes[1].color },
    { label: 'PTZ', value: latest?.ptzStreams ?? '-', color: GREEN },
  ];
  const metricWidth = (width - 42) / metrics.length;
  const valueSize = compact ? 16 : 25;
  const prior = incident && history.filter(s => s.ts < focus && focus-s.ts <= 15000 && Number.isFinite(s.mbps));
  const preImpact = incident?.firstImpactAt != null ? incident.firstImpactMbps : prior?.length ? Math.max(...prior.map(s => s.mbps)) : null;
  const issue = incident ? [incident.title, incident.affected + ' affected', preImpact == null ? 'Prior upload unavailable' :
    preImpact.toFixed(1) + '/' + capacity + ' Mbps before onset'].join(' · ') : status === 'Monitoring' ? '' : status;
  const statusSize = compact ? 16 : 22;
  return <svg width="100%" style={{ minHeight: height }} viewBox={`0 0 ${width} ${height}`} role="img"
    aria-label={status + '. ' + metrics.map(m => m.value + ' ' + m.label).join(', ')}
    fontFamily={FONT}>
    <defs><clipPath id={clip}><rect x={left} y={top} width={right-left} height={bottom-top}/></clipPath></defs>
    {metrics.map(({label,value,color}, i) => <g key={label} transform={`translate(${inset + i * metricWidth},0)`}>
      <text y={valueSize+2} fontWeight="650" fontSize={valueSize} fill={color}
        textLength={textWidth(value+' '+label,valueSize,650) > metricWidth-4 ? metricWidth-4 : undefined} lengthAdjust="spacingAndGlyphs">{value} {label}</text>
    </g>)}
    <g clipPath={`url(#${clip})`}>
      {/* Upload fill rendered first so it stays underneath everything. */}
      {path.map((p,i) => <path key={i} d={p.area} fill={BLUE} opacity=".23"/>)}
      {/* Row backgrounds render underneath everything else so existing timeline appearance is preserved. */}
      {bands.map(band => <g key={band.label} opacity={band.opacity}>
        <rect x={left} y={band.top} width={right-left} height={band.bottom-band.top} fill={band.color} opacity=".16"/>
        <path d={`M${left} ${band.top}H${right} M${left} ${band.bottom}H${right}`} stroke={band.color} strokeWidth="2"/>
      </g>)}
      {incidents.map(i => <rect key={i.id} x={x(i.start)} y={top} height={bottom-top}
        width={Math.max(0,x(i.ended ?? end)-x(i.start))} fill={i.impact ? '#ff6761' : '#ffbb49'} opacity=".07"/>)}
      {incident && [incident.start, incident.ended].filter(t => t != null).map(t =>
        <path key={t} d={`M${x(t)} ${top}V${bottom}`} stroke="#ffd379" strokeWidth="3"/>)}
      {times.map(t => <path key={t} d={`M${x(t)} ${top}V${bottom}`} stroke="#323232"/>)}
      {ticks.map(t => <path key={t} d={`M${left} ${y(t)}H${right}`} stroke="#393939"/>)}
      <path d={`M${left} ${y(capacity * .85)}H${right}`} stroke="#cd993e" strokeWidth="2" strokeDasharray="10 6" opacity=".8">
        <title>Upload warning at 85% capacity</title>
      </path>
      <text x={(left+right)/2} y={y(capacity*.85)-4} textAnchor="middle" fontSize={compact ? 14 : 18} fill="#deb45c">85%</text>
      {attendance.map(({ts,count,lx,w,track}) => {
        const by = userTop + 2 + track * flagRow;
        return <g key={ts} opacity={usersBand.opacity}>
          <rect x={lx} y={by} width={w} height={flagFont+4} fill="#331b47"/>
          <text x={lx+4} y={by+flagFont} fontSize={flagFont} fontWeight="650" fill={PURPLE}>{count}</text>
        </g>;
      })}
      {flags.map(f => {
        const base = f.top + flagRow;
        return <g key={JSON.stringify([f.tab,f.lane,f.kind,f.source,f.ts])}><title>{f.events.map(e => [clock.format(e.ts), f.text, e.source, e.reason].filter(Boolean).join(' · ')).join('\n')}</title>
          {f.events.map((event, i) => {
            const anchor = x(event.ts);
            const tip = bottom - 4;
            const color = eventStyles[event.kind].color;
            return <g key={i}><path d={`M${Math.max(f.left,Math.min(anchor,f.left+f.width))} ${base} H${anchor} V${tip}`}
              stroke={color} strokeWidth={compact ? 3 : 4} opacity={i === 0 ? 1 : .55} strokeDasharray="11 6"/>
              <circle cx={anchor} cy={tip} r={i === 0 ? 5 : 3} fill={color}/></g>;
          })}
        </g>;
      })}
      {flags.map(f => <g key={JSON.stringify([f.tab,f.lane,f.kind,f.source,f.ts])}>
        <title>{f.events.map(e => [clock.format(e.ts), eventStyles[e.kind].label, e.source, e.reason].filter(Boolean).join(' · ')).join('\n')}</title>
        <rect x={f.left} y={f.top} width={f.width} height={flagRow-2} rx="2" fill={eventStyles[f.kind].color}/>
        <text x={f.left+3} y={f.top+flagFont} fontWeight="650" fontSize={flagFont} textLength={textWidth(f.text,flagFont,650)>f.width-6 ? f.width-6 : undefined} lengthAdjust="spacingAndGlyphs" fill="#080808">{f.text}</text>
      </g>)}
    </g>
    {issue && <text x={right} y={bottom-8} textAnchor="end" fill="#ffd379" stroke="black" strokeWidth="4" paintOrder="stroke" fontSize={statusSize}
      textLength={textWidth(issue,statusSize)>right-left ? right-left : undefined} lengthAdjust="spacingAndGlyphs">{issue}</text>}
    {ticks.map(t => <text key={t} x={(left+right)/2} y={y(t)+4} textAnchor="middle" fill="#aab3bd" fontSize={compact ? 15 : 19}>{t}</text>)}
    {bands.map(band => <text key={band.label} opacity={band.opacity} x={left+4} y={band.top+labelFont+2}
      textAnchor="start" fontSize={labelFont} fontWeight="700" fill={band.color} stroke="#080808" strokeWidth="3" paintOrder="stroke">{band.label}</text>)}
    {times.filter(t => x(t) - textWidth(minute.format(t),timeFont)/2 >= inset && x(t) + textWidth(minute.format(t),timeFont)/2 < right-liveTimeWidth-8).map(t => <text key={t} x={x(t)} y={bottom+22} textAnchor="middle" fill="#aab3bd" fontSize={compact ? 15 : 19}>{minute.format(t)}</text>)}
    <text x={right} y={bottom+22} textAnchor="end" fill="#ddd" fontSize={compact ? 15 : 19}>{clock.format(end)}</text>
    {/* Upload line rendered last so it draws overtop of everything. */}
    <g clipPath={`url(#${clip})`}>{path.flatMap((p,i) => p.runs.map((run,j) => <path key={i+':'+j} d={run.d} stroke={run.color} strokeWidth="4" strokeLinejoin="round" fill="none"/>))}</g>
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
