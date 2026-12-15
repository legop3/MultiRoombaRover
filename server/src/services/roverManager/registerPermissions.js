module.exports = function registerPermissions(register) {
  register({ key: 'rover.drive', label: 'Drive rovers', defaultEnabled: true, description: 'Join and control a rover when eligible.' });
  register({ key: 'rover.drive-open-private', label: 'Drive open private rovers', defaultEnabled: false, description: 'Join a private rover while its owner has it open.' });
};
