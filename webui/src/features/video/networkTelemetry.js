// A new page load starts a new episode. Socket.IO reconnects reuse this module.
export const networkPage = globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const peers = new WeakMap();
const listeners = new Set();
let enabled = false;
let pending = [];
let sequence = 0;
let client;
let timer;
let sending = false;

export function reportReaderEnd(instance, kind) {
  if (enabled && client?.connected) client.emit('network:readerEnd', { instance, kind });
}

export function setVideoPeer(video, pc) {
  if (video) peers.set(video, pc);
}
function report(kind, source = '') {
  if (!enabled) return;
  pending.push({ kind, source, at: performance.now(), seq: ++sequence });
  pending = pending.slice(-64);
  schedule();
}
export function reportPlaybackFailure(source) {
  if (source) report('startFailed', String(source));
}

function schedule() {
  if (timer || sending || !client?.connected || !pending.length) return;
  timer = setTimeout(() => {
    timer = null;
    if (!enabled || !client.connected || !pending.length) return;
    sending = true;
    const now = performance.now();
    client.timeout(4000).emit('network:reports', pending.map(({ at, ...row }) => ({ ...row, age: now - at })), (err, seq) => {
      sending = false;
      if (!err && Number.isSafeInteger(seq)) pending = pending.filter(row => row.seq > seq);
      else if (!err) pending = [];
      schedule();
    });
  }, 400);
}
export function bindNetworkTelemetry(socket) {
  client = socket;
  // pagehide covers navigation and reload as well as closing a tab. Delivery is best effort.
  window.addEventListener('pagehide', () => { if (enabled && client.connected) client.volatile.emit('network:pageExit'); });
  window.addEventListener('pageshow', () => { if (enabled && client.connected) client.volatile.emit('network:pageReturn'); });
  socket.on('network:enabled', (value, fresh) => {
    enabled = value === true;
    if (!enabled) pending = [];
    for (const update of listeners) update(fresh === true);
    schedule();
  });
  socket.on('disconnect', reason => {
    if (reason !== 'io client disconnect' && reason !== 'io server disconnect') report('offline');
  });
  socket.io.on('reconnect_attempt', () => report('retry'));
}

// The component owns the viewing interval so replacing a failed peer does not
// end the interruption. Only state changes travel over the control socket.
export function observeVideo(video, source) {
  if (!video || !source) return;
  let visible = true, interval, active = false, stopped = false, busy = false;
  let lastPeer, lastFrames, lastBytes, lastProgress, stalled;
  async function sample() {
    if (busy) return;
    busy = true;
    try {
      const pc = peers.get(video);
      let frames, bytes;
      if (pc && pc.connectionState !== 'closed') {
        const stats = await pc.getStats();
        for (const row of stats.values()) {
          if (row.type === 'inbound-rtp' && row.kind === 'video') {
            frames = row.framesDecoded;
            bytes = row.bytesReceived;
          }
        }
      }
      if (!active || stopped || peers.get(video) !== pc) return;
      const progress = pc === lastPeer && (frames != null ? frames > lastFrames : bytes > lastBytes);
      if (progress) {
        lastProgress = performance.now();
        if (stalled) report('resume', source);
        stalled = false;
      } else if (!stalled && performance.now() - lastProgress >= 10000) {
        stalled = true;
        report('stall', source);
      }
      lastPeer = pc;
      lastFrames = frames;
      lastBytes = bytes;
    } catch { /* Unsupported or closed peer stats are missing observations. */ }
    finally { busy = false; }
  }
  function update(refresh = false) {
    const next = enabled && visible && !document.hidden && !stopped;
    if (next === active) {
      if (refresh === true && active) report(stalled ? 'stall' : 'view', source);
      return;
    }
    active = next;
    clearInterval(interval);
    if (!active) { report('end', source); return; }
    report('view', source);
    lastPeer = null;
    stalled = false;
    lastProgress = performance.now();
    interval = setInterval(sample, 2500);
  }
  const observer = typeof IntersectionObserver === 'function' && new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    update();
  });
  if (observer) observer.observe(video);
  listeners.add(update);
  document.addEventListener('visibilitychange', update);
  update();
  return () => {
    stopped = true;
    update();
    listeners.delete(update);
    if (observer) observer.disconnect();
    document.removeEventListener('visibilitychange', update);
  };
}
