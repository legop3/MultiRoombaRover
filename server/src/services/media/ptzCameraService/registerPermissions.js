module.exports = function registerPermissions(register) {
  register({ key: 'camera.use-ptz', label: 'Use PTZ camera', defaultEnabled: false, description: 'Enter the PTZ camera and participate in its turns.' });
};
