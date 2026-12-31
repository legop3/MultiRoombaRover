const io = require('../../globals/io');
const { loadConfig, registerConfigurationHandler } = require('../../configuration');
const createRouter = require('./router');
const mediaReaders = require('./mediaReaders');
const history = require('./history');
const roverManager = require('../roverManager');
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
  events.push({ serial: ++changeSerial, ts, kind, source, reason, name: page.socket?.data.nickname || page.name || '', tab: page.tab, user: page.user, page: page.key });

}
function isInterruption(event) {
  return event.kind === 'drop' || event.kind === 'stall' || event.kind.endsWith(':drop') || event.kind.endsWith(':timeout');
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
  let symptoms = recent.filter(isInterruption);
  // A same-page reconnect can confirm an ambiguous transport close minutes later.
  // Evaluate the original failure times together, without merging unrelated outages.
  if (newMarkers.some(isInterruption) && new Set(symptoms.map(e => e.user)).size < 2) {
    const failures = events.filter(e => e.ts >= observationStart && isInterruption(e));
    for (const marker of newMarkers) {
      if (!isInterruption(marker) || now - marker.ts <= 60_000) continue;
      const cluster = failures.filter(e => e.ts <= marker.ts && marker.ts - e.ts <= 60_000);
      if (new Set(cluster.map(e => e.user)).size >= 2) {
        symptoms = cluster;
        break;
      }
    }
  }
  const impacted = new Set(symptoms.map(e => e.user));
  // A burst of unconfirmed transport closures is observable even when nobody returns.
  // A single tab close or navigation is insufficient evidence for an outage.
  const confirmed = new Set(recent.filter(e => e.kind === 'drop').map(e => e.page + ':' + e.ts));
  const abrupt = recent.filter(e => e.kind === 'close' && e.reason === 'transport close'
    && now - e.ts <= 10000 && !confirmed.has(e.page + ':' + e.ts));
  const uncertainCluster = new Set(abrupt.map(e => e.user)).size >= 3;
  const mediaTotal = s => s.videoStreams == null || s.audioStreams == null ? null : s.videoStreams + s.audioStreams;
  const currentStreams = mediaTotal(last);
  const priorMedia = samples.find(s => now - s.ts <= 20000 && now - s.ts >= 10000 && mediaTotal(s) != null);
  // A drop in readers while people remain online deserves a report. On its own
  // it cannot distinguish planned stream changes from a media service failure.
  const plannedDepartures = recent.filter(e => now - e.ts <= 20000 && e.kind.endsWith(':leave')).length;
  const mediaLoss = priorMedia && currentStreams != null && last.connected >= 2
    && last.connected >= priorMedia.connected * .8 && mediaTotal(priorMedia) - currentStreams - plannedDepartures >= 3
    && currentStreams <= mediaTotal(priorMedia) * .25;
  const clustered = impacted.size >= 2 || uncertainCluster || mediaLoss;
  const advisory = highSince && now - highSince >= 30_000;
  if (!active && !advisory && !clustered) return;
  if (active?.impact && clustered && active.lastCluster && now - active.lastCluster > 60000) {
    // Separate durable reports let Discord catch up with every wave after an outage.
    history.save({ ...active, updated: now, ended: now, endReason: 'Followed by another disruption' });
    active = null;
    participants.clear();
    observationStart = Math.min(...symptoms.map(e => e.ts), now);
    quietSince = 0;
  }
  if (!active) {
    const start = Math.min(Math.max(observationStart, highSince || now), ...symptoms.map(e => e.ts), ...(uncertainCluster ? abrupt.map(e => e.ts) : []));
    active = { id: now, scope: 'wan', start, capacity: config.uploadMbps, title: 'High WAN upload', updated: now, affected: 0, recovered: 0, sources: [], impact: false, peak: null };
  }
  // Buffered browser observations can arrive after the server detected the loss.
  for (const e of symptoms) active.start = Math.min(active.start, e.ts);
  const related = events.filter(e => e.ts >= active.start);
  const failures = related.filter(isInterruption);
  // Retain participant state for long incidents even as raw events age out.
  for (const e of related) {
    if (!isInterruption(e) && !['resume', 'reconnect'].includes(e.kind) && !e.kind.endsWith(':join')) continue;
    const key = JSON.stringify([e.user, e.page, e.source]);
    const state = participants.get(key);
    const failure = isInterruption(e);
    if (failure || state) {
      if (!state || e.ts >= state.ts) participants.set(key, { user: e.user, ts: e.ts, recovered: !failure });
    }
  }
  const users = new Set([...participants.values()].map(p => p.user));
  const unresolved = new Set([...participants.values()].filter(p => !p.recovered).map(p => p.user));
  const sources = [...new Set([...active.sources, ...failures.map(e => e.source).filter(Boolean)])].slice(0, 50);
  const evidence = samples.filter(s => s.ts >= active.start - 60_000 && s.mbps != null);
  const peak = evidence.reduce((v, s) => Math.max(v ?? 0, s.mbps), active.peak);
  const impact = active.impact || clustered;
  let title = active.title;
  let assessment = active.assessment || 'Upload stayed above 85% of the configured limit for at least 30 seconds.';
  // A sustained capacity advisory can contain separate waves of viewer loss.
  // Send a new notification when a fresh wave follows a quiet minute.
  const newWave = clustered && (!active.lastCluster || now - active.lastCluster > 60000);
  if (newWave) active.wave = (active.wave || 0) + 1;
  if (clustered) {
    active.lastCluster = now;
    const onset = Math.min(now, ...(symptoms.length ? symptoms : abrupt).map(e => e.ts));
    const prior = samples.filter(s => s.ts <= onset && onset - s.ts <= 15000 && s.mbps != null);
    const before = prior.reduce((v, s) => Math.max(v ?? 0, s.mbps), null);
    const sameFeed = impacted.size >= 2 && symptoms.every(e => e.kind === 'stall') && new Set(symptoms.map(e => e.source)).size === 1;
    const saturated = before != null && before >= config.uploadMbps * .85;
    const mediaUnavailable = impacted.size >= 2 && currentStreams == null
      && samples.some(s => s.ts <= onset && onset - s.ts < 30000 && mediaTotal(s) != null);
    if (mediaUnavailable) {
      title = 'Possible media service disruption';
      assessment = 'The MediaMTX control API stopped responding around the time multiple WAN users reported interruptions. Media delivery failure is suspected.';
    } else if (mediaLoss && impacted.size < 2) {
      title = 'WAN media readership fell';
      assessment = 'Established video and audio-only readers fell from ' + mediaTotal(priorMedia) + ' to ' + currentStreams + ' while ' + last.connected + ' tabs remained online. Cause unconfirmed.';
    } else if (sameFeed) {
      title = 'Shared stream interruption';
      assessment = 'Multiple WAN viewers stalled on ' + symptoms[0].source + '. The stream or its delivery path may be responsible.';
    } else if (impacted.size >= 2 && saturated) {
      title = 'Likely WAN congestion';
      assessment = 'Multiple WAN users had interruptions following high upload.';
    } else {
      title = uncertainCluster && impacted.size < 2 ? 'Cluster of unexplained disconnections' : 'WAN connection disruption';
      assessment = 'Cause undetermined. ' + (uncertainCluster ? 'Several WAN transports closed together; browser exit was unconfirmed.' : 'Several WAN users reported interruptions.');
    }
    assessment += before == null ? ' No recent WAN reading before onset.' : ' Pre-impact upload: ' + before.toFixed(1) + ' / ' + config.uploadMbps + ' Mbps.';
    if (active.firstImpactAt == null || onset < active.firstImpactAt) {
      active.firstImpactAt = onset;
      active.firstImpactMbps = before;
    }
    if (newWave) active.clusterAt = onset;
    active.unconfirmed = Math.max(active.unconfirmed || 0, new Set(abrupt.map(e => e.user)).size);
  }
  const stalled = [...pages.values()].some(p => p.socket && [...p.views.values()].some(state => state === 'stall'));
  active.viewers = Math.max(active.viewers || 0, ...samples.filter(s => s.ts >= active.start - 60_000).map(s => s.viewers), last.viewers);
  // Notify the channel when a shared disruption grows materially, even without a quiet interval.
  if (impact && users.size >= Math.max(4, (active.notifiedUsers || 0) * 2)) {
    active.wave = (active.wave || 0) + 1;
    active.notifiedUsers = users.size;
  } else if (newWave) active.notifiedUsers = users.size;
  const changed = newWave || !active.saved || title !== active.title || users.size !== active.affected || active.recovered !== users.size - unresolved.size || sources.length !== active.sources.length;
  Object.assign(active, { title, assessment, impact, sources, affected: users.size, recovered: users.size - unresolved.size, peak });
  // Silence after a client vanishes ends the observation, not proof that it recovered.
  quietSince = high || clustered || symptoms.length || stalled || (!impact && last.mbps == null) ? 0 : quietSince || now;
  if (quietSince && now - quietSince >= 30_000) {
    active.ended = now;
    active.endReason = unresolved.size || active.unconfirmed || (active.impact && !active.affected) ? 'No further interruptions observed' : 'Recovered';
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
  return events.filter(e => e.ts > from).map(({ ts, kind, source, reason, tab, name }) => ({ ts, kind, source, reason, tab, name }));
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
  mediaReaders.setPolling(next.enabled);
  router = null;
  for (const socket of io.sockets.sockets.values()) attach(socket);
  for (const socket of watching) socket.emit('network:reset');
  if (!next.enabled) return;
  history.open();
  lastIncident = history.recent()[0];
  let lastSerial = changeSerial;
  const instance = router = createRouter(next);
  let measurement = { mbps: null, error: null, measuredAt: null };
  let media = { videoStreams: null, audioStreams: null, ptzStreams: null };
  let previousReaders = null;
  let nextMediaPoll = 0;
  async function pollMedia() {
    nextMediaPoll = Infinity;
    try {
      const { established, videoStreams, audioStreams, ptzStreams } = await mediaReaders.sample();
      if (router !== instance) return;
      media = { videoStreams, audioStreams, ptzStreams };
      if (previousReaders) {
        for (const [id, reader] of established) {
          if (!previousReaders.has(id) && reader.page) record(reader.page, reader.lane + ':join', Date.now(), reader.source, reader.audio ? 'Audio reader' : 'Video reader');
        }
        for (const [id, reader] of previousReaders) {
          if (established.has(id) || !reader.page) continue;
          let kind = reader.endKind || 'unknown';
          if (!reader.endKind && !reader.page.socket && reader.page.reason === 'Page exited') kind = 'leave';
          else if (!reader.endKind && !reader.page.socket && ['ping timeout', 'transport error'].includes(reader.page.reason)) kind = 'drop';
          if (kind !== 'leave' && reader.closeEvidence === 'timeout') kind = 'timeout';
          record(reader.page, reader.lane + ':' + kind, Date.now(), reader.source, reader.closeEvidence || (reader.endKind ? 'Player reported ' + reader.endKind : reader.page.socket ? 'Reader disappeared' : reader.page.reason));
        }
      }
      previousReaders = established;
    }
    catch { previousReaders = null; media = { videoStreams: null, audioStreams: null, ptzStreams: null }; }
    finally { nextMediaPoll = performance.now() + 3000; }
  }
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
      if (started >= nextMediaPoll) void pollMedia();
      const connected = onlinePages.length;
      const viewers = onlinePages.filter(page => page.views.size).length;
      const sample = { ts, ...measurement, ...media, connected, viewers, drops: markers.filter(e => e.kind === 'drop').length, stalls: markers.filter(e => e.kind === 'stall').length };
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
    socket.emit('network:init', { enabled: config.enabled, capacity: config.uploadMbps, samples, events: publicEvents(0), incidents: config.enabled ? history.recent() : [] });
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
