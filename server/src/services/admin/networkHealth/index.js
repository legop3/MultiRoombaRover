// Network Health Service
// Purpose: Records how WAN viewers' connections behave next to the measured upload, once a second, for the network page.
const io = require('../../../globals/io');
const { loadConfig, registerConfigurationHandler } = require('../../../configuration');
const createRouter = require('./router');
const mediaReaders = require('./mediaReaders');
const history = require('./history');
const createMediaPoller = require('./mediaPoller');
const { createIncidentTracker } = require('./incidentTracker');
const { publicEvents } = require('./events');
const roverManager = require('../../rovers/roverManager');
const logger = require('../../../globals/logger').child('networkHealth');

const TIMELINE_INTERVAL_MS = 1000;
const ROUTER_INTERVAL_MS = 3000;
const WINDOW = 30 * 60_000;
const pages = new Map();
let events = [], samples = [], config, router, timer, routerTimer, tracker, mediaPoller;
let changeSerial = 0;
const watching = new Set();

function record(page, kind, ts = Date.now(), source = '', reason = '') {
  events.push({ serial: ++changeSerial, ts, kind, source, reason, name: page.socket?.data.nickname || page.name || '', tab: page.tab, user: page.user, page: page.key });
}

function configure(next) {
  clearTimeout(timer);
  clearTimeout(routerTimer);
  router?.close();
  tracker?.close('Monitoring reconfigured');
  tracker = null;
  mediaPoller?.stop();
  pages.clear();
  samples = [];
  events = [];
  config = next;
  mediaReaders.setPolling(next.enabled);
  router = null;
  for (const socket of io.sockets.sockets.values()) attach(socket);
  for (const socket of watching) socket.emit('network:reset');
  if (!next.enabled) return;
  history.open();
  tracker = createIncidentTracker(next);
  mediaPoller = createMediaPoller(record);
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
      const markers = events.filter(e => e.serial > lastSerial)
        .map(({ ts, kind, reason, source, tab, name }) => ({ ts, kind, reason, source, tab, name }));
      lastSerial = changeSerial;
      const onlinePages = [...pages.values()].filter(page => page.socket);
      for (const page of onlinePages) {
        const assigned = roverManager.getPrimaryRoverForSocket(page.socket.id);
        if (assigned && page.rover && assigned !== page.rover) record(page, 'switch', ts, assigned, page.rover);
        if (assigned) {
          page.rover = assigned;
          page.lastAssigned = ts;
        } else if (ts - page.lastAssigned > 10000) page.rover = null;
        page.name = page.socket.data.nickname || page.name;
      }
      mediaPoller.pollIfDue();
      const connected = onlinePages.length;
      const viewers = onlinePages.filter(page => page.views.size).length;
      const sample = { ts, ...measurement, ...mediaPoller.totals(), connected, viewers, drops: markers.filter(e => e.kind === 'drop').length, stalls: markers.filter(e => e.kind === 'stall').length };
      samples = [...samples.filter(s => s.ts > ts - WINDOW), sample];
      events = events.filter(e => ts - e.ts < WINDOW);
      for (const [key, page] of pages) {
        if (!page.socket && ts - page.lost > WINDOW) pages.delete(key);
      }
      const stalled = onlinePages.some(page => [...page.views.values()].includes('stall'));
      tracker.observe({ now: ts, newMarkers: markers, events, samples, stalled });
      const incident = tracker.current();
      for (const socket of watching) {
        socket.emit('network:update', { sample, events: markers, incident: incident?.updated >= ts ? incident : null });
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
  if (!config.enabled || !mediaReaders.isWanSocket(socket)) { socket.emit('network:enabled', false); return; }
  if (typeof id !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(id) || !socket.data.userId) return;
  const key = JSON.stringify([socket.data.userId, id]);
  const page = pages.get(key) || { key, tab: id.slice(-8), user: socket.data.userId, views: new Map(), sequence: 0 };
  page.name = socket.data.nickname || page.name;
  socket.emit('network:enabled', true, !pages.has(key));
  const returning = page.lost && !page.socket;
  const back = returning && page.established && ['transport close', 'transport error', 'ping timeout'].includes(page.reason);
  if (back && page.reason === 'transport close') record(page, 'drop', page.lost, '', 'Transport closed, same page returned');
  if (back) record(page, 'reconnect', Date.now(), '', page.reason);
  else if (!returning || page.reason !== 'Startup retry') record(page, 'connect', Date.now(), '', socket.conn.transport.name);
  Object.assign(page, { socket, lost: 0, established: false });
  // Engine.IO emits heartbeat after a client pong. Initial transport churn
  // before a working heartbeat isn't an established connection dropping.
  socket.conn.once('heartbeat', () => { if (page.socket === socket) page.established = true; });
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
    socket.emit('network:init', { enabled: config.enabled, capacity: config.uploadMbps, samples, events: publicEvents(events, 0), incidents: config.enabled ? history.recent() : [] });
  });
  socket.on('network:leave', () => watching.delete(socket));
  socket.on('network:readerEnd', ({ instance, kind }) => mediaReaders.markEnd(socket, instance, kind));
  socket.on('network:pageExit', () => {
    if (socket.data.networkPage) socket.data.networkExitAt = Date.now();
  });
  socket.on('network:pageReturn', () => { socket.data.networkExitAt = 0; });
  socket.on('network:reports', (rows, ack) => {
    const page = socket.data.networkPage;
    if (!page || page.socket !== socket || !Array.isArray(rows) || rows.length > 64) return;
    const now = Date.now();
    if (page.lastBatch && now - page.lastBatch < 250) return;
    page.lastBatch = now;
    for (const row of rows) {
      if (!row || !Number.isSafeInteger(row.seq) || row.seq <= page.sequence || !Number.isFinite(row.age)) continue;
      page.sequence = row.seq;
      if (!['view', 'end', 'stall', 'resume', 'retry', 'offline', 'startFailed'].includes(row.kind)) continue;
      const ts = now - Math.max(0, Math.min(WINDOW, row.age));
      const source = typeof row.source === 'string' ? row.source.slice(0, 80) : '';
      if (row.kind === 'end') page.views.delete(source);
      else if (row.kind !== 'startFailed' && source && (page.views.has(source) || page.views.size < 32)) page.views.set(source, row.kind);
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
    const leaving = Date.now() - (socket.data.networkExitAt || 0) < 20000;
    page.reason = socket.data.plannedTransportClose ? 'Planned closure' : leaving ? 'Page exited' : reason;
    if (!page.established && ['transport close', 'transport error', 'ping timeout'].includes(page.reason)) {
      page.reason = 'Startup retry';
      return;
    }
    if (['ping timeout', 'transport error'].includes(page.reason)) record(page, 'drop', page.lost, '', reason);
    else record(page, 'close', page.lost, '', page.reason);
  });
});
configure(loadConfig().networkHealth);
registerConfigurationHandler('networkHealth', configure);
