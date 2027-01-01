module.exports = function registerPermissions(register) {
  register({ key: 'neato.operate', label: 'Operate Neato', defaultEnabled: true, description: 'Control the Neato vacuum.' });
};
