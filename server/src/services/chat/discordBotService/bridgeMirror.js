// Copies command replies made in a bridged Discord channel into web chat.
const { sanitizeMentions } = require('../../../helpers/text');
const { sendExternalMessage } = require('../chatService');
const { commandReplyToText } = require('../chatService/commandResultFormatter');
const { getGuildConfig } = require('../discordGuildStore');
const { parseCommandText } = require('../operatorCommandService/config');

function createBridgeMirror({ client, config }) {
  function isTextCommand(content) {
    // Both transports share this parser so command detection cannot drift from
    // the dispatcher when an installation changes its prefix.
    return parseCommandText(content, config).matched;
  }

  function isBridgeChannelMessage(message) {
    if (!message?.guild?.id || !message?.channelId) return false;
    const guildConfig = getGuildConfig(message.guild.id);
    return Boolean(guildConfig?.channelId && String(message.channelId) === String(guildConfig.channelId));
  }

  function createBridgeMirroredCommandMessage(message) {
    if (!isBridgeChannelMessage(message) || !isTextCommand(message.content)) return message;
    const originalReply = message.reply.bind(message);
    return Object.assign(Object.create(message), {
      reply: async (payload) => {
        const sent = await originalReply(payload);
        const text = sanitizeMentions(commandReplyToText(payload));
        if (text) {
          // Discord command replies are mirrored to web chat by the Discord
          // command adapter, not by the chat bridge. The bridge continues to
          // ignore bot-authored Discord messages, which prevents typing helper
          // messages and bot replies from feeding back into chat.
          sendExternalMessage({
            text,
            nickname: client.user?.username || 'Rover bot',
            role: 'admin',
            roverId: null,
            discordGuildId: message.guild.id,
            discordGuildName: message.guild.name,
            discordGuildIconUrl: message.guild.iconURL?.({ extension: 'png', size: 64 }) || null,
            discordChannelId: message.channelId,
            discordUserId: client.user?.id || null,
            discordUserName: client.user?.username || 'Rover bot',
            discordUserAvatarUrl: client.user?.displayAvatarURL?.({ extension: 'png', size: 64 }) || null,
            bot: true,
            profileImage: client.user?.displayAvatarURL?.({ extension: 'png', size: 64 }) || null,
          });
        }
        return sent;
      },
    });
  }

  return { createBridgeMirroredCommandMessage };
}

module.exports = { createBridgeMirror };
