// Disconnects everyone but lockdown admins while the server is in lockdown.
const io = require('../../../globals/io');
const { MODES, modeEvents } = require('../modeManager');
const { isLockdownAdmin } = require('../roleService');

function disconnectForLockdown(socket) {
  socket.emit('lockdown', { message: 'Server is in lockdown mode' });
  socket.disconnect(true);
}

function clearLockdownTimer(socket) {
  if (socket?.data?.lockdownTimer) {
    clearTimeout(socket.data.lockdownTimer);
    socket.data.lockdownTimer = null;
  }
}

function enforceLockdown() {
  for (const socket of io.sockets.sockets.values()) {
    if (!isLockdownAdmin(socket)) {
      disconnectForLockdown(socket);
    }
  }
}

module.exports = {
  clearLockdownTimer,
};

modeEvents.on('change', (mode) => {
  if (mode === MODES.LOCKDOWN) {
    enforceLockdown();
  }
});
