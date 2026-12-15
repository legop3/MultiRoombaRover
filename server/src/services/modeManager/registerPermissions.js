module.exports = function registerPermissions(register) {
  register({ key: 'rover.drive-restricted', label: 'Drive in Restricted mode', defaultEnabled: false, description: 'Drive while server access is restricted.' });
};
