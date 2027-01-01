// Chart Layout
// Purpose: Works out where everything on the network chart goes; NetworkChart only draws the result.
import { chartEvent, usersLane, orderedLanes, eventStyles } from './chartEvents.js';
import { textWidth } from './chartDrawing.js';

// Normally the last few minutes, or centred on the first failure of the incident being viewed.
export function timeWindow({ history, events, incident, minutes }) {
  const latest = history.at(-1);
  const onset = incident && (incident.firstImpactAt ?? events.reduce((first, e) => {
    const kind = chartEvent(e)?.kind;
    return e.ts >= incident.start && ['drop','timeout','stall'].includes(kind) ? Math.min(first, e.ts) : first;
  }, Infinity));
  const focus = incident && (Number.isFinite(onset) ? onset : incident.clusterAt ?? incident.start);
  const halfWindow = incident && Math.max(15000, Math.min(minutes*30000, Math.max(
    focus - (history[0]?.ts ?? focus), (latest?.ts ?? focus) - focus)));
  const end = incident ? focus + halfWindow : latest?.ts ?? Date.now();
  const start = incident ? focus - halfWindow : end - minutes*60000;
  return { start, end, focus };
}

export function groupEvents(events, start, end) {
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
  return flags;
}

// The people-online count, printed at each point where it changed.
export function placeAttendance({ samples, x, left, right, labelFont, fontSize }) {
  const attendance = [];
  const attendanceEdges = [left + 6 + textWidth(usersLane.label, labelFont, 700)];
  for (const sample of samples) {
    if (sample.connected == null || sample.connected === attendance.at(-1)?.count) continue;
    const count = sample.connected;
    const w = textWidth(String(count), fontSize, 650) + 8;
    // The opening count can sit beside the label at the start of the window.
    const opening = !attendance.length && x(sample.ts) < left + 2;
    const lx = Math.min(right-w, opening ? attendanceEdges[0] + 2 : x(sample.ts));
    let track = attendanceEdges.findIndex(edge => edge + 2 <= lx);
    if (track < 0) track = attendanceEdges.length;
    attendanceEdges[track] = lx + w;
    attendance.push({ ts: sample.ts, count, lx, track, w });
  }
  return { attendance, trackCount: attendanceEdges.length };
}

// Gives every event flag a place in its row, making rows taller where flags would overlap.
export function placeBands({ flags, attendance, attendanceTracks, x, left, right, top, labelFont, flagFont, flagRow }) {
  let traceTop = top;
  const bands = [];
  // Empty rows still need to fit the label; flag stacking can only make rows taller.
  const minRowHeight = labelFont + 5;
  for (let lane = 0; lane < orderedLanes.length; lane++) {
    const def = orderedLanes[lane];
    // Users row has no flags; flag lanes are shifted by the Users row at the front.
    const flagLane = def.users ? -1 : lane - 1;
    const bandTop = traceTop;
    const flagTop = traceTop + 2;
    const edges = [left + 6 + textWidth(def.label, labelFont, 700)];
    const laneFlags = flags.filter(f => f.lane === flagLane);
    for (const f of laneFlags) {
      const target = f.kind === 'switch' ? f.reason + ' → ' + f.source : f.source;
      f.text = [eventStyles[f.kind].label, f.name, target].filter(Boolean).join(' ') +
        (f.kind !== 'switch' && f.events.length > 1 ? ' ×' + f.events.length : '');
      f.width = Math.min(right-left, Math.ceil(textWidth(f.text,flagFont,650)) + 6);
      f.left = Math.max(left, Math.min(right-f.width,x(f.ts)-f.width/2));
      let track = edges.findIndex(edge => edge + 2 <= f.left);
      if (track < 0) track = edges.length;
      edges[track] = f.left + f.width;
      f.top = flagTop + track * flagRow;
    }
    const bandBottom = Math.max(bandTop + minRowHeight, flagTop + (def.users ? attendanceTracks * flagRow : edges.length * flagRow) + 2);
    const hasEvents = def.users ? attendance.length > 1 : laneFlags.length > 0;
    bands.push({ ...def, top: bandTop, bottom: bandBottom, opacity: hasEvents ? 1 : 0.25 });
    traceTop = bandBottom + 4;
  }
  return { bands, bottom: traceTop - 4 };
}
