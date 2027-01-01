const { canUse } = require('../identityService');
const { getRole } = require('../roleService');
const { getSocketIp, isLocalNetwork } = require('../../../helpers/ipResolver');

function allowsSpectatorMedia(socket) {
  return getRole(socket) !== 'spectator' || isLocalNetwork(getSocketIp(socket))
    || canUse(socket, 'spectator.external-access');
}

module.exports = { allowsSpectatorMedia };
