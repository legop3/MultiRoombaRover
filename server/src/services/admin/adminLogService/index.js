// Keeps a short history of admin-relevant events and streams it to signed-in admins.
const { v4: uuidv4 } = require('uuid');
const io = require('../../../globals/io');
const { getRole, isAdmin, roleEvents } = require('../../access/roleService');
const { getSocketIp } = require('../../../helpers/ipResolver');

const ADMIN_ROLES = new Set(['admin', 'lockdown']);
const MAX_HISTORY = 200;
const history = [];

function pushEntry(entry) {
  history.push(entry);
  if (history.length > MAX_HISTORY) {
    history.shift();
  }
}

function emitToAdmins(event, payload) {
  io.sockets.sockets.forEach((socket) => {
    if (!isAdmin(socket)) return;
    socket.emit(event, payload);
  });
}

function logAdminEvent({ label, message, ip, meta = null, socketId = null }) {
  const entry = {
    id: uuidv4(),
    ts: Date.now(),
    label: label || null,
    message: message || '',
    ip: ip || null,
    meta: meta || null,
    socketId: socketId || null,
  };
  pushEntry(entry);
  emitToAdmins('adminlog:entry', entry);
}

function hydrateSocket(socket) {
  if (!socket || !isAdmin(socket)) return;
  socket.emit('adminlog:init', history);
}

io.on('connection', (socket) => {
  hydrateSocket(socket);
  const ip = getSocketIp(socket);
  if (ip) {
    logAdminEvent({
      label: 'socket',
      message: 'Socket connected',
      ip,
      meta: { role: getRole(socket) },
      socketId: socket.id,
    });
  }
  socket.on('disconnect', () => {
    const disconnectIp = getSocketIp(socket);
    if (!disconnectIp) return;
    logAdminEvent({
      label: 'socket',
      message: 'Socket disconnected',
      ip: disconnectIp,
      meta: { role: getRole(socket) },
      socketId: socket.id,
    });
  });
});

roleEvents.on('change', ({ socket, role }) => {
  if (!socket) return;
  if (!isAdmin(socket)) return;
  hydrateSocket(socket);
});

module.exports = {
  logAdminEvent,
};
