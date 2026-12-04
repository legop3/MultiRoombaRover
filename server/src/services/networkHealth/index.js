const io = require('../../globals/io');
const { loadConfig, registerConfigurationHandler } = require('../../configuration');
const createRouter = require('./router');
const history = require('./history');
const logger = require('../../globals/logger').child('networkHealth');

const TIMELINE_INTERVAL_MS = 1000;
const ROUTER_INTERVAL_MS = 3000;
const WINDOW = 30 * 60_000;
const pages = new Map();
let events = [], samples = [], active, config, router, timer, routerTimer, highSince, quietSince;
let lastIncident, changeSerial = 0;
let observationStart = Date.now();
const watching = new Set();

function record(page, kind, ts = Date.now(), source = '', reason = '') {
  events.push({ serial: ++changeSerial, ts, kind, source, reason, tab: page.tab, user: page.user, page: page.key });
  if (events.length > 6000) events.splice(0, 1000);
}
function summarize(now, newMarkers) {
  events = events.filter(e => now - e.ts < WINDOW);
  for (const [key, page] of pages) {
    if (!page.socket && now - page.lost > WINDOW) pages.delete(key);
  }
  const last = samples.at(-1);
  const high = last.mbps != null && last.mbps >= config.uploadMbps * 0.85;
  highSince = high ? highSince || now : 0;
  const recent = events.filter(e => now - e.ts <= 60_000 && e.ts >= observationStart);
  let symptoms = recent.filter(e => ['drop', 'stall'].includes(e.kind));
  // A same-page reconnect can confirm an ambiguous transport close minutes later.
  // Evaluate the original failure times together, without merging unrelated outages.
  if (newMarkers.some(e => e.kind === 'drop' || e.kind === 'stall') && new Set(symptoms.map(e => e.user)).size < 2) {
    const failures = events.filter(e => e.ts >= observationStart && ['drop', 'stall'].includes(e.kind));
    for (const marker of newMarkers) {
      if (!['drop', 'stall'].includes(marker.kind) || now - marker.ts <= 60_000) continue;
      const cluster = failures.filter(e => e.ts <= marker.ts && marker.ts - e.ts <= 60_000);
      if (new Set(cluster.map(e => e.user)).size >= 2) {
        symptoms = cluster;
        break;
      }
    }
  }
  const impacted = new Set(symptoms.map(e => e.user));
  const advisory = highSince && now - highSince >= 30_000;
  if (!active && !advisory && impacted.size < 2) return;
  if (!active) {
    const start = Math.min(highSince || now, ...symptoms.map(e => e.ts));
    active = { id: now, start, capacity: config.uploadMbps, title: 'High WAN upload', updated: now, affected: 0, recovered: 0, sources: [], impact: false, peak: null };
  }
  // Buffered browser observations can arrive after the server detected the loss.
  for (const e of symptoms) active.start = Math.min(active.start, e.ts);
  const related = events.filter(e => e.ts >= active.start);
  const failures = related.filter(e => ['drop', 'stall'].includes(e.kind));
  // Retain participant state for long incidents even as raw events age out.
  for (const e of related) {
    if (!['drop', 'stall', 'resume', 'reconnect'].includes(e.kind)) continue;
    const key = JSON.stringify([e.user, e.page, e.source]);
    const state = participants.get(key);
    const failure = e.kind === 'drop' || e.kind === 'stall';
    if (failure || state) {
      if (!state || e.ts >= state.ts) participants.set(key, { user: e.user, ts: e.ts, recovered: !failure });
    }
  }
  const users = new Set([...participants.values()].map(p => p.user));
  const unresolved = new Set([...participants.values()].filter(p => !p.recovered).map(p => p.user));
  const sources = [...new Set([...active.sources, ...failures.map(e => e.source).filter(Boolean)])].slice(0, 50);
  const evidence = samples.filter(s => s.ts >= active.start - 60_000 && s.mbps != null);
  const peak = evidence.reduce((v, s) => Math.max(v ?? 0, s.mbps), active.peak);
  const impact = active.impact || impacted.size >= 2;
  let title = active.title;
  if (impact) {
    const onset = failures.length ? Math.min(...failures.map(e => e.ts)) : now;
    const congestion = evidence.some(s => s.ts <= onset && onset - s.ts <= 30_000 && s.mbps >= config.uploadMbps * 0.85);
    const sharedSource = sources.length === 1 && failures.every(e => e.source);
    if (title !== 'Likely WAN congestion') title = congestion && !sharedSource ? 'Likely WAN congestion' : sharedSource ? 'Shared stream interruption' : 'Connection disruption';
  }
  const stalled = [...pages.values()].some(p => p.socket && [...p.views.values()].some(state => state === 'stall'));
  active.viewers = Math.max(active.viewers || 0, ...samples.filter(s => s.ts >= active.start - 60_000).map(s => s.viewers), last.viewers);
  const changed = !active.saved || title !== active.title || users.size !== active.affected || active.recovered !== users.size - unresolved.size || sources.length !== active.sources.length;
  Object.assign(active, { title, impact, sources, affected: users.size, recovered: users.size - unresolved.size, peak });
  // Silence after a client vanishes ends the observation, not proof that it recovered.
  quietSince = high || symptoms.length || stalled || (!impact && last.mbps == null) ? 0 : quietSince || now;
  if (quietSince && now - quietSince >= 30_000) {
    active.ended = now;
    active.endReason = unresolved.size ? 'No further interruptions observed' : 'Recovered';
  }
  if (changed || active.ended || now - active.updated >= 60_000) {
    active.updated = now;
    active.saved = true;
    active.timeline = samples.filter(s => s.ts >= active.start - 60_000);
    active.events = publicEvents(active.start - 60_000);
    history.save(active);
    lastIncident = active;
  }
  if (active.ended) {
    active = null;
    participants.clear();
    observationStart = now;
    quietSince = 0;
  }
}
const participants = new Map();

function publicEvents(from) {
  return events.filter(e => e.ts > from).slice(-500).map(({ ts, kind, source, reason, tab }) => ({ ts, kind, source, reason, tab }));
}

function configure(next) {
  clearTimeout(timer);
  clearTimeout(routerTimer);
  router?.close();
  if (active) history.save({ ...active, updated: Date.now(), ended: Date.now(), endReason: 'Monitoring reconfigured' });
  active = null;
  participants.clear();
  pages.clear();
  samples = [];
  events = [];
  observationStart = Date.now();
  highSince = quietSince = 0;
  config = next;
  router = null;
  for (const socket of io.sockets.sockets.values()) attach(socket);
  for (const socket of watching) socket.emit('network:reset');
  if (!next.enabled) return;
  history.open();
  lastIncident = history.recent()[0];
  let lastSerial = changeSerial;
  const instance = router = createRouter(next);
  let measurement = { mbps: null, error: null, measuredAt: null };
  async function pollRouter() {
    try {
      const result = await instance.sample();
      measurement = { ...result, measuredAt: Date.now() };
    } catch (error) {
      measurement = { mbps: null, error: error.message, measuredAt: Date.now() };
    } finally {
      // Wait from the reply so the next request lands after Net-SNMP's counter cache expires.
      if (router === instance) routerTimer = setTimeout(pollRouter, ROUTER_INTERVAL_MS);
    }
  }
  pollRouter();

  function tick() {
    const started = performance.now();
    try {
      const ts = Date.now();
      const markers = events.filter(e => e.serial > lastSerial).slice(-500)
        .map(({ ts, kind, reason, source, tab }) => ({ ts, kind, reason, source, tab }));
      lastSerial = changeSerial;
      const onlinePages = [...pages.values()].filter(page => page.socket);
      const connected = new Set(onlinePages.map(page => page.user)).size;
      const viewers = new Set(onlinePages.filter(page => page.views.size).map(page => page.user)).size;
      const sample = { ts, ...measurement, connected, viewers, drops: markers.filter(e => e.kind === 'drop').length, stalls: markers.filter(e => e.kind === 'stall').length };
      samples = [...samples.filter(s => s.ts > ts - WINDOW), sample];
      summarize(ts, markers);
      for (const socket of watching) {
        socket.emit('network:update', { sample, events: markers, incident: (active || lastIncident)?.updated >= ts ? (active || lastIncident) : null });
      }
    } catch (error) { logger.warn('Network monitor sample failed', { error: error.message }); }
    finally {
      if (router === instance) timer = setTimeout(tick, Math.max(0, TIMELINE_INTERVAL_MS - (performance.now() - started)));
    }
  }
  tick();
}

function attach(socket) {

  socket.data.networkPage = null;
  const id = socket.handshake.auth?.networkPage;
  if (!config.enabled) { socket.emit('network:enabled', false); return; }
  if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(id) || !socket.data.userId) return;
  const key = JSON.stringify([socket.data.userId, id]);
  const page = pages.get(key) || { key, tab: id.slice(-8), user: socket.data.userId, views: new Map(), sequence: 0 };
  socket.emit('network:enabled', true, !pages.has(key));
  if (page.lost && !page.socket) {
    if (page.reason === 'transport close') record(page, 'drop', page.lost, '', 'Transport closed, same page returned');
    record(page, 'reconnect', Date.now(), '', page.reason + ' · ' + Math.round((Date.now() - page.lost) / 1000) + 's gap');
  }
  Object.assign(page, { socket, lost: 0 });
  record(page, 'connect', Date.now(), '', socket.conn.transport.name);
  socket.conn.once('upgrade', transport => {
    if (pages.get(key) === page && page.socket === socket) record(page, 'transport', Date.now(), '', transport.name);
  });
  pages.set(key, page);
  socket.data.networkPage = page;
}
io.on('connection', socket => {
  attach(socket);
  socket.on('network:watch', () => {
    // Subscribing exposes observations only. Configuration has its own authorized gateway.
    watching.add(socket);
    socket.emit('network:init', { enabled: config.enabled, capacity: config.uploadMbps, samples, events: publicEvents(0), incidents: config.enabled ? history.recent() : [] });
  });
  socket.on('network:leave', () => watching.delete(socket));
  socket.on('network:reports', (rows, ack) => {
    const page = socket.data.networkPage;
    if (!page || page.socket !== socket || !Array.isArray(rows) || rows.length > 64) return;
    const now = Date.now();
    if (page.lastBatch && now - page.lastBatch < 250) return;
    page.lastBatch = now;
    for (const row of rows) {
      if (!row || !Number.isSafeInteger(row.seq) || row.seq <= page.sequence || !Number.isFinite(row.age)) continue;
      page.sequence = row.seq;
      if (!['view', 'end', 'stall', 'resume', 'retry', 'offline'].includes(row.kind)) continue;
      const ts = now - Math.max(0, Math.min(WINDOW, row.age));
      const source = typeof row.source === 'string' ? row.source.slice(0, 80) : '';
      if (row.kind === 'end') page.views.delete(source);
      else if (source && (page.views.has(source) || page.views.size < 32)) page.views.set(source, row.kind);
      record(page, row.kind, ts, source);
    }
    if (typeof ack === 'function') ack(page.sequence);
  });
  socket.on('disconnect', reason => {
    watching.delete(socket);
    const page = socket.data.networkPage;
    if (!page || page.socket !== socket) return;
    page.socket = null;
    page.lost = Date.now();
    page.reason = socket.data.plannedTransportClose ? 'Planned closure' : reason;
    if (['ping timeout', 'transport error'].includes(page.reason)) record(page, 'drop', page.lost, '', reason);
    else record(page, 'close', page.lost, '', page.reason);
  });
});
configure(loadConfig().networkHealth);
registerConfigurationHandler('networkHealth', configure);
