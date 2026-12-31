module.exports = function registerPermissions(register) {
  register({ key: 'spectator.external-access', aliases: ['external spectator', 'remote spectator', 'external spectator access'], label: 'View spectator media remotely', defaultEnabled: true, description: 'View video, snapshots and replays, and listen to audio while spectating outside the local network.' });
};
