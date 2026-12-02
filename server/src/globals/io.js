// Global Socket.IO
// Purpose: Stores the singleton Socket.IO server instance for cross-service access. Scope: Exposes getters/setters used during startup wiring and runtime event emission.
const { Server: SocketIOServer } = require('socket.io');
const { httpServer } = require('./http');
const { MAX_UPLOAD_BYTES } = require('../services/roverSpeakerService/sources/files/uploadLimits');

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
io.sockets.setMaxListeners(40);
io.of('/').setMaxListeners(40);

module.exports = io;
