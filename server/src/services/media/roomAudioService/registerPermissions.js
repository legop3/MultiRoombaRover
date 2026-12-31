module.exports = function registerPermissions(register) {
  register({ key: 'room.listen-audio', label: 'Listen to room audio', defaultEnabled: true, description: 'Listen to available room microphones.' });
};
