const listItems = require('../../media/mediaMtxService/listItems');
const { getSocketIp, isLocalNetwork } = require('../../../helpers/ipResolver');

const logger = require('../../../globals/logger').child('networkHealth');
const readers = new Map();
let polling = false;

function isWanSocket(socket) {
  const ip = getSocketIp(socket);
  return Boolean(ip) && !isLocalNetwork(ip);
}
function track(id, socket, stream, session, instance) {
  if (!id || !isWanSocket(socket)) return;
  // Signaling reaches MediaMTX through loopback. Bind its reader ID to the
  // authorized socket before counting the established session from the Control API.
  const audio = stream.type === 'roomAudio' || (stream.type === 'rover' && (stream.id.endsWith('-audio') || stream.speaker));
  session.readerIds ??= new Set();
  session.readerIds.add(id);
  readers.set(id, { audio, lane: stream.type === 'ptz' ? 'ptz' : 'webrtc', session, source: stream.baseId || stream.id, page: socket.data.networkPage, instance, socketId: socket.id, created: Date.now() });
}
async function sample() {
  const sessions = await listItems('webrtcsessions');
  const present = new Set();
  const established = new Map();
  let videoStreams = 0, audioStreams = 0, ptzStreams = 0;
  for (const s of sessions) {
    present.add(s.id);
    const reader = readers.get(s.id);
    if (!reader || s.state !== 'read' || !s.peerConnectionEstablished) continue;
    established.set(s.id, reader);
    if (reader.lane === 'ptz') ptzStreams++;
    if (reader.audio) audioStreams++;
    else videoStreams++;
  }
  for (const [id, reader] of readers) {
    if (!present.has(id) && Date.now() - reader.created > 30000) {
      reader.session.readerIds.delete(id);
      readers.delete(id);
    }
  }
  return { videoStreams, audioStreams, ptzStreams, established };
}
function markEnd(socket, instance, kind) {
  if (!socket.data.networkPage || typeof instance !== 'string' || !['drop', 'leave'].includes(kind)) return;
  for (const reader of readers.values()) {
    if (reader.socketId === socket.id && reader.instance === instance) reader.endKind = kind;
  }
}
function observeLog(line) {
  if (!polling) return;
  const close = /\[WebRTC\] \[session ([0-9a-f]{8})\] closed: (.+)/.exec(line);
  if (!close) return;
  // MediaMTX logs the first four UUID bytes. An ambiguous prefix is insufficient evidence.
  const matches = [...readers].filter(([id]) => id.startsWith(close[1]));
  if (matches.length !== 1) return;
  const reader = matches[0][1];
  // Keep the full server diagnostic private; some errors contain network addresses.
  if (/timeout|timed out|deadline exceeded/i.test(close[2])) reader.closeEvidence = 'timeout';
  else if (close[2] === 'peer connection closed') reader.closeEvidence = 'peer closed';
}

function setPolling(enabled) {
  polling = enabled;
  if (!enabled) for (const [id, reader] of readers) {
    if (reader.released) readers.delete(id);
  }
}
function release(session, closeReaders) {
  // A live peer connection can briefly outlast its authorization socket.
  for (const id of session.readerIds || []) {
    const reader = readers.get(id);
    if (closeReaders && reader && !reader.released) {
      reader.endKind ||= 'leave';
      // Revocation can precede browser cleanup. Close only readers bound to this authorization.
      void fetch('http://127.0.0.1:9997/v3/webrtcsessions/kick/' + encodeURIComponent(id), {
        method: 'POST', signal: AbortSignal.timeout(1500),
      }).then(response => {
        if (!response.ok && response.status !== 404) throw new Error('HTTP ' + response.status);
      }).catch(error => logger.warn('Could not release WebRTC reader', { error: error.message }));
    }
    if (polling && reader) reader.released = true;
    else readers.delete(id);
  }
}
module.exports = { track, sample, observeLog, markEnd, setPolling, release, isWanSocket };
