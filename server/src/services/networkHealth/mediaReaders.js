const listItems = require('../mediaMtxService/listItems');
const { getSocketIp, isLocalNetwork } = require('../../helpers/ipResolver');

const readers = new Map();
let polling = false;

function isWanSocket(socket) {
  const ip = getSocketIp(socket);
  return Boolean(ip) && !isLocalNetwork(ip);
}
function track(id, socket, stream, session) {
  if (!id || !isWanSocket(socket)) return;
  // Signaling reaches MediaMTX through loopback. Bind its reader ID to the
  // authorized socket before counting the established session from the Control API.
  const audio = stream.type === 'roomAudio' || (stream.type === 'rover' && (stream.id.endsWith('-audio') || stream.speaker));
  session.readerIds ??= new Set();
  session.readerIds.add(id);
  readers.set(id, { audio, session, created: Date.now() });
}
async function sample() {
  const sessions = await listItems('webrtcsessions');
  const present = new Set();
  let videoStreams = 0, audioStreams = 0;
  for (const s of sessions) {
    present.add(s.id);
    const reader = readers.get(s.id);
    if (!reader || s.state !== 'read' || !s.peerConnectionEstablished) continue;
    if (reader.audio) audioStreams++;
    else videoStreams++;
  }
  for (const [id, reader] of readers) {
    if (!present.has(id) && Date.now() - reader.created > 30000) {
      reader.session.readerIds.delete(id);
      readers.delete(id);
    }
  }
  return { videoStreams, audioStreams };
}
function setPolling(enabled) {
  polling = enabled;
  if (!enabled) for (const [id, reader] of readers) {
    if (reader.released) readers.delete(id);
  }
}
function release(session) {
  // A live peer connection can briefly outlast its authorization socket.
  for (const id of session.readerIds || []) {
    const reader = readers.get(id);
    if (polling && reader) reader.released = true;
    else readers.delete(id);
  }
}
module.exports = { track, sample, setPolling, release, isWanSocket };
