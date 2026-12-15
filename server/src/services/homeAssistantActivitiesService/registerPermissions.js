module.exports = function registerPermissions(register) {
  register({ key: 'activities.control', label: 'Use activity controls', defaultEnabled: true, description: 'Operate Home Assistant activities and room lights.' });
};
