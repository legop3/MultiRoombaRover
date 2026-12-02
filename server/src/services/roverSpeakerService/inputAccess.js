const io = require('../../globals/io');
const roverManager = require('../roverManager');
const { isAdmin } = require('../roleService');
const turnService = require('../turnService');
const { isMuted, isVerified, verificationEvents } = require('../verificationService');

function check(socket, id) {
  if (!roverManager.rovers.get(id)?.meta?.media?.audioPlayback?.enabled) throw new Error('Rover speaker unavailable');
  if (isAdmin(socket)) return;
  if (!isVerified(socket)) throw new Error('VIP verification required');
  if (isMuted(socket)) throw new Error('Muted');
  if (!roverManager.isDriver(id, socket) || !turnService.canDrive(id, socket)) {
    throw new Error('Only the current driver can play audio');
  }
}

function watchInputAccess(inputs, stop) {
  function recheck(input) {
    if (!input) return;
    const socket = io.sockets.sockets.get(input.owner);
    try {
      if (!socket) throw new Error('Socket disconnected');
      check(socket, input.id);
    } catch {
      stop(input);
    }
  }

  verificationEvents.on('change', ({ socketId } = {}) => {
    for (const input of inputs.values()) if (input.owner === socketId) recheck(input);
  });
  roverManager.managerEvents.on('driver', ({ roverId }) => recheck(inputs.get(roverId)));
  roverManager.managerEvents.on('rover', ({ roverId, action }) => {
    if (action === 'removed' && inputs.has(roverId)) stop(inputs.get(roverId));
  });
  turnService.turnEvents.on('activeDriver', ({ roverId }) => recheck(inputs.get(roverId)));
  io.on('connection', socket => {
    socket.on('disconnect', () => {
      for (const input of inputs.values()) if (input.owner === socket.id) stop(input);
    });
  });
}

function onInputRequest(socket, event, handler, { requireAccess = true } = {}) {
  socket.on(event, async (payload = {}, reply = () => {}) => {
    try {
      const id = String(payload.roverId || '').trim();
      if (requireAccess) check(socket, id);
      reply({ success: true, ...await handler(id, payload) });
    } catch (error) {
      reply({ error: error.message });
    }
  });
}

module.exports = { watchInputAccess, onInputRequest };
