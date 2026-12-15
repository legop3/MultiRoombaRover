module.exports = function registerPermissions(register) {
  register({ key: 'barcode.vote', label: 'Vote in barcode games', defaultEnabled: true, description: 'Vote for the next barcode game.' });
};
