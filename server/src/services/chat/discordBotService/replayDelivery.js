// Posts web-requested replays to the Discord replay channel.
const { AttachmentBuilder } = require('discord.js');
const io = require('../../../globals/io');
const { sanitizeMentions } = require('../../../helpers/text');
const { rovers } = require('../../rovers/roverManager');
const { getActiveDrivers } = require('../../rovers/turnService');
const { getNickname } = require('../../access/nicknameService');
const {
  DEFAULT_ALLOWED_MENTIONS,
  startDiscordTypingLoop,
  firstAttachmentFromMessage,
  buildDiscordReplayMediaPayload,
} = require('../../media/replayDeliveryService/discordUpload');
const { createReplayCaptionBuilder } = require('../../media/replayDeliveryService/caption');
const {
  buildReplayFilename,
  buildAcceptedMessage,
  buildStatusMessage,
} = require('../../media/replayDeliveryService/replayJob');

// `config` and `discordConfig` are live objects: read them when a replay is delivered.
function createReplayDeliveryProvider({ logger, channelIO, config, discordConfig }) {
  const replayCaption = createReplayCaptionBuilder({
    io,
    rovers,
    getActiveDrivers,
    getNickname,
    sanitizeMentions,
  });

  return {
    async begin(job) {
      const channelId = discordConfig.channels?.replay;
      if (!discordConfig.enabled || !channelId) throw new Error('Discord replay delivery is disabled');
      const progressMessage = await channelIO.sendToChannel(channelId, buildAcceptedMessage(job), {}, DEFAULT_ALLOWED_MENTIONS);
      if (!progressMessage) throw new Error('Discord replay progress message could not be sent');
      const channel = await channelIO.fetchChannel(channelId);
      return {
        channelId,
        progressMessage,
        stopTyping: startDiscordTypingLoop(channel, logger, 'web replay delivery'),
      };
    },
    async deliver({ job, context, buffer, usedSources = job.sources, missingSources = [] }) {
      const progressMessage = context?.progressMessage;
      try {
        if (progressMessage?.edit) {
          await progressMessage.edit({ content: buildStatusMessage(job, 'uploading'), allowedMentions: DEFAULT_ALLOWED_MENTIONS });
        }
        // Every delivery path uses the job creation time, so a Discord upload
        // and a server-hosted fallback always expose the same replay filename.
        const attachment = new AttachmentBuilder(buffer, { name: buildReplayFilename(job) });
        const body = replayCaption.build({ job, usedSources, missingSources });
        const uploadMessage = await channelIO.sendToChannel(context.channelId, body, { files: [attachment] }, DEFAULT_ALLOWED_MENTIONS);
        if (!uploadMessage) throw new Error('Discord upload did not return a message');
        const media = buildDiscordReplayMediaPayload({ message: uploadMessage, attachment: firstAttachmentFromMessage(uploadMessage), job });
        if (!media) throw new Error('Discord upload did not include a replay attachment URL');
        if (progressMessage?.edit) {
          // The attachment URL is already durable once Discord returns it. A
          // cosmetic progress-edit failure must not trigger a duplicate local
          // replay or replace the successful media payload sent to clients.
          await progressMessage.edit({ content: buildStatusMessage(job, 'ready'), allowedMentions: DEFAULT_ALLOWED_MENTIONS }).catch((err) => {
            logger.warn('Discord replay uploaded but progress message update failed', { jobId: job.id, error: err.message });
          });
        }
        return media;
      } catch (err) {
        err.progressMessage = progressMessage;
        throw err;
      } finally {
        if (context?.stopTyping) context.stopTyping();
      }
    },
    async completeFallback({ context, media }) {
      const publicBaseUrl = String(config.publicUrl || '').replace(/\/$/, '');
      const publicUrl = publicBaseUrl ? `${publicBaseUrl}${media.url}` : media.url;
      if (context?.progressMessage?.reply) {
        await context.progressMessage.reply({
          content: `Replay hosted by the rover server: ${publicUrl}`,
          allowedMentions: DEFAULT_ALLOWED_MENTIONS,
        });
      }
    },
  };
}

module.exports = { createReplayDeliveryProvider };
