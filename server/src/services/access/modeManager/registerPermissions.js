module.exports = function registerPermissions(register) {
  register({ key: 'site.restricted-access', label: 'Access the site in Restricted mode', defaultEnabled: false, description: 'Use the site while the server is in Restricted mode.' });
};
