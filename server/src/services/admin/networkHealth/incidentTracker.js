// Network Incident Tracker
// Purpose: Decides when viewer interruptions or high upload add up to an incident, and follows it until it ends.
const history = require('./history');
const { isInterruption, publicEvents } = require('./events');

function mediaTotal(sample) {
  return sample.videoStreams == null || sample.audioStreams == null ? null : sample.videoStreams + sample.audioStreams;
}

function distinctUsers(events) {
  return new Set(events.map(e => e.user)).size;
}

function findSymptoms({ now, newMarkers, events, recent }) {
  const symptoms = recent.filter(isInterruption);
  // A same-page reconnect can confirm an ambiguous transport close minutes later.
  // Evaluate the original failure times together, without merging unrelated outages.
  if (newMarkers.some(isInterruption) && distinctUsers(symptoms) < 2) {
    const failures = events.filter(isInterruption);
    for (const marker of newMarkers) {
      if (!isInterruption(marker) || now - marker.ts <= 60_000) continue;
      const cluster = failures.filter(e => e.ts <= marker.ts && marker.ts - e.ts <= 60_000);
      if (distinctUsers(cluster) >= 2) {
        return cluster;
      }
    }
  }
  return symptoms;
}

// Names the most likely cause of a cluster of interruptions from what else happened around its onset.
function describeCluster({ symptoms, impacted, uncertainCluster, mediaLoss, priorMedia, samples, onset, capacity }) {
  const last = samples.at(-1);
  const currentStreams = mediaTotal(last);
  let title, assessment;
  const prior = samples.filter(s => s.ts <= onset && onset - s.ts <= 15000 && s.mbps != null);
  const before = prior.reduce((v, s) => Math.max(v ?? 0, s.mbps), null);
  const sameFeed = impacted.size >= 2 && symptoms.every(e => e.kind === 'stall') && new Set(symptoms.map(e => e.source)).size === 1;
  const saturated = before != null && before >= capacity * .85;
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
  assessment += before == null ? ' No recent WAN reading before onset.' : ' Pre-impact upload: ' + before.toFixed(1) + ' / ' + capacity + ' Mbps.';
  return { title, assessment, before };
}

function createIncidentTracker(config) {
  const participants = new Map();
  let active = null;
  let latest = history.recent()[0];
  let observationStart = Date.now();
  let highSince = 0, quietSince = 0;

  // Retain participant state for long incidents even as raw events age out.
  function noteParticipants(related) {
    for (const e of related) {
      if (!isInterruption(e) && !['resume', 'reconnect'].includes(e.kind) && !e.kind.endsWith(':join')) continue;
      const key = JSON.stringify([e.user, e.page, e.source]);
      const state = participants.get(key);
      const failure = isInterruption(e);
      if (failure || state) {
        if (!state || e.ts >= state.ts) participants.set(key, { user: e.user, ts: e.ts, recovered: !failure });
      }
    }
  }

  function forgetActive(from) {
    active = null;
    participants.clear();
    observationStart = from;
    quietSince = 0;
  }

  function observe({ now, newMarkers, events, samples, stalled }) {
    const last = samples.at(-1);
    const high = last.mbps != null && last.mbps >= config.uploadMbps * 0.85;
    highSince = high ? highSince || now : 0;
    const recent = events.filter(e => now - e.ts <= 60_000 && e.ts >= observationStart);
    const symptoms = findSymptoms({ now, newMarkers, recent, events: events.filter(e => e.ts >= observationStart) });
    const impacted = new Set(symptoms.map(e => e.user));
    // A burst of unconfirmed transport closures is observable even when nobody returns.
    // A single tab close or navigation is insufficient evidence for an outage.
    const confirmed = new Set(recent.filter(e => e.kind === 'drop').map(e => e.page + ':' + e.ts));
    const abrupt = recent.filter(e => e.kind === 'close' && e.reason === 'transport close'
      && now - e.ts <= 10000 && !confirmed.has(e.page + ':' + e.ts));
    const uncertainCluster = distinctUsers(abrupt) >= 3;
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
      forgetActive(Math.min(...symptoms.map(e => e.ts), now));
    }
    if (!active) {
      const start = Math.min(Math.max(observationStart, highSince || now), ...symptoms.map(e => e.ts), ...(uncertainCluster ? abrupt.map(e => e.ts) : []));
      active = { id: now, scope: 'wan', start, capacity: config.uploadMbps, title: 'High WAN upload', updated: now, affected: 0, recovered: 0, sources: [], impact: false, peak: null };
    }
    // Buffered browser observations can arrive after the server detected the loss.
    for (const e of symptoms) active.start = Math.min(active.start, e.ts);
    const related = events.filter(e => e.ts >= active.start);
    const failures = related.filter(isInterruption);
    noteParticipants(related);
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
      const cluster = describeCluster({ symptoms, impacted, uncertainCluster, mediaLoss, priorMedia, samples, onset, capacity: config.uploadMbps });
      ({ title, assessment } = cluster);
      if (active.firstImpactAt == null || onset < active.firstImpactAt) {
        active.firstImpactAt = onset;
        active.firstImpactMbps = cluster.before;
      }
      if (newWave) active.clusterAt = onset;
      active.unconfirmed = Math.max(active.unconfirmed || 0, distinctUsers(abrupt));
    }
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
      active.events = publicEvents(events, active.start - 60_000);
      history.save(active);
      latest = active;
    }
    if (active.ended) forgetActive(now);
  }

  return {
    observe,
    // The incident to show right now: the open one, or the last one saved.
    current: () => active || latest,
    close(endReason) {
      if (active) history.save({ ...active, updated: Date.now(), ended: Date.now(), endReason });
      forgetActive(Date.now());
    },
  };
}

module.exports = { createIncidentTracker };
