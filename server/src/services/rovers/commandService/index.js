// Command Service
// Purpose: Receives rover commands from browsers and offers the same command path to other services.
const io = require('../../../globals/io');
const roverManagement = require('../roverManagementService');
const { isAdmin } = require('../../access/roleService');
const logger = require('../../../globals/logger').child('commandService');
const { subscribeCommandRecording, recordCommandRequest } = require('./recording');
const { issueCommand, handleAck, setDriveCooldown, commandEvents } = require('./issueCommand');
const { getRecentDriveActivity } = require('./driverActivity');
const { watchRoomLightLock } = require('./laserLock');
const { submitCommand } = require('./submitCommand');

function issueUpdateToAllRovers() {
  const updated = [];
  const failed = [];

  roverManagement.rovers.forEach((record) => {
    if (!record?.ws) return;

    const roverId = String(record.roverId);
    try {
      // Use the same narrow update payload as the per-rover admin action. The
      // browser only asks for "update all"; roverd still owns the privileged
      // pull/install/restart sequence through its fixed self-update helper.
      issueCommand(roverId, { type: 'update' });
      updated.push(roverId);
    } catch (err) {
      failed.push({ roverId, error: err.message });
    }
  });

  return { updated, failed };
}

io.on('connection', (socket) => {
  const recordedCommand = (request, reply) => recordCommandRequest(socket, request, reply, (message, cb) => submitCommand(socket, message, cb));
  socket.on('command', recordedCommand);

  socket.on('command:updateAllRovers', (_payload = {}, cb) => {
    const reply = typeof cb === 'function' ? cb : () => {};
    try {
      if (!isAdmin(socket)) {
        throw new Error('Not authorized');
      }

      const result = issueUpdateToAllRovers();
      logger.warn('Admin requested update for all online rovers', {
        socketId: socket.id,
        updated: result.updated,
        failed: result.failed,
      });
      reply(result);
    } catch (err) {
      logger.warn('Update-all rovers rejected', socket.id, err.message);
      reply({ error: err.message });
    }
  });
});

watchRoomLightLock(issueCommand);

module.exports = {
  issueCommand,
  handleAck,
  getRecentDriveActivity,
  setDriveCooldown,
  commandEvents,
  subscribeCommandRecording,
};
