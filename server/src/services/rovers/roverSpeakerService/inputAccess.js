const { canUse } = require('../../access/identityService');
const io = require('../../../globals/io');
const roverManager = require('../roverManager');
const { isAdmin } = require('../../access/roleService');
const turnService = require('../turnService');
const { verificationEvents } = require('../../access/verificationService');

const EVENT_PERMISSIONS = {
  roverMic: 'rover.transmit-microphone',
  roverFile: 'rover.play-audio-file',
  roverSstv: 'rover.send-sstv',
};

function check(socket, id, key) {
  if (!roverManager.rovers.get(id)?.meta?.media?.audioPlayback?.enabled) throw new Error('Rover speaker unavailable');
  if (isAdmin(socket)) return;
  if (!canUse(socket, key)) throw new Error('Permission required');
  if (!roverManager.canDrive(id, socket)) {
    throw new Error('Only the current driver can play audio');
  }
}

function watchInputAccess(inputs, stop, key) {
  function recheck(input) {
    if (!input) return;
    const socket = io.sockets.sockets.get(input.owner);
    try {
      if (!socket) throw new Error('Socket disconnected');
      check(socket, input.id, key);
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
      if (requireAccess) check(socket, id, EVENT_PERMISSIONS[event.split(':')[0]]);
      reply({ success: true, ...await handler(id, payload) });
    } catch (error) {
      reply({ error: error.message });
    }
  });
}

module.exports = { watchInputAccess, onInputRequest };
