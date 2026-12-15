module.exports = function registerPermissions(register) {
  register({ key: 'site.access', order: 0, aliases: ['site', 'ban'], label: 'Can use site', defaultEnabled: true, description: 'Access the site with this identity.' });
  register({ key: 'session.multiple-driver-tabs', label: 'Use multiple driver tabs', defaultEnabled: false, description: 'Keep multiple driver or PTZ tabs active.' });
};
