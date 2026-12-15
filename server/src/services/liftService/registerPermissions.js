module.exports = function registerPermissions(register) {
  register({ key: 'lift.operate', label: 'Operate lift', defaultEnabled: true, description: 'Move the room lift.' });
};
