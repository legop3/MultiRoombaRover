module.exports = function registerPermissions(register) {
  register({ key: 'spectator.external-access', aliases: ['external spectator', 'remote spectator', 'external spectator access'], label: 'Spectate remotely', defaultEnabled: true, description: 'Use the spectator page from outside the local network.' });
};
