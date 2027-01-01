// Global Socket.IO
// Purpose: Stores the singleton Socket.IO server instance for cross-service access. Scope: Exposes getters/setters used during startup wiring and runtime event emission.
const { Server: SocketIOServer } = require('socket.io');
const { httpServer } = require('./http');
const { MAX_UPLOAD_BYTES } = require('../services/rovers/roverSpeakerService/sources/files/uploadLimits');

const io = new SocketIOServer(httpServer, {
  cors: { origin: '*' },
  transports: ['websocket', 'polling'],
  pingInterval: 5000,
  pingTimeout: 7000,
  // Polling can base64-wrap Socket.IO's binary attachments at the transport layer.
  maxHttpBufferSize: Math.ceil(MAX_UPLOAD_BYTES / 3) * 4 + 1024,
});

/*
  Optional feature gateways now remain registered while disabled so an admin
  can enable them live without adding a second listener tree. Forty is a small
  explicit allowance for those one-time service owners, not an unlimited value
  that could hide duplicate registrations during repeated configuration saves.
*/
io.sockets.setMaxListeners(60);
io.of('/').setMaxListeners(60);

/*
  Every client event is (payload, acknowledgement). Handlers destructure the
  payload and call the acknowledgement, and an exception in a Socket.IO listener
  stops the whole server process. Default parameters only cover missing values,
  so a null payload or non-function acknowledgement is repaired here, once,
  before any service sees the packet. This must stay the first middleware.
*/
io.use((socket, next) => {
  socket.use((packet, nextPacket) => {
    const args = packet.slice(1);
    // Some events carry only an acknowledgement.
    const payload = typeof args[0] === 'function' ? undefined : args[0];
    const acknowledge = args.find((arg) => typeof arg === 'function') || (() => {});
    // Socket.IO dispatches this same array, so it must be changed in place.
    packet.splice(1, packet.length, payload ?? {}, acknowledge);
    nextPacket();
  });
  next();
});

module.exports = io;
