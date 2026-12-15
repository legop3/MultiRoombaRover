module.exports = function registerPermissions(register) {
  register({ key: 'chat.send', order: 1, aliases: ['chat', 'mute'], label: 'Can chat', defaultEnabled: true, description: 'Send messages and typing indicators.' });
};
