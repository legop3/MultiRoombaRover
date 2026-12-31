// Discord-specific pieces of a replay upload: finding the attachment and showing "typing".
const { normalizeReplaySources } = require('./replayJob');

const DEFAULT_ALLOWED_MENTIONS = { parse: [], repliedUser: false };

function firstAttachmentFromMessage(message) {
  if (!message?.attachments) return null;
  if (typeof message.attachments.first === 'function') return message.attachments.first() || null;
  if (typeof message.attachments.values === 'function') return message.attachments.values().next().value || null;
  return null;
}

function buildDiscordReplayMediaPayload({ message, attachment, job }) {
  if (!attachment?.url) return null;
  return {
    jobId: job.id,
    status: 'ready',
    title: job.title,
    requester: job.requester,
    requestedBy: job.requestedBy || null,
    url: attachment.url,
    proxyUrl: attachment.proxyURL || attachment.proxyUrl || null,
    messageUrl: message?.url || null,
    filename: attachment.name || attachment.filename || 'replay.mp4',
    size: Number.isFinite(attachment.size) ? attachment.size : null,
    contentType: attachment.contentType || null,
    discord: {
      channelId: message?.channelId || null,
      messageId: message?.id || null,
      attachmentId: attachment.id || null,
    },
    sources: normalizeReplaySources(job.sources),
    ts: Date.now(),
  };
}

function startDiscordTypingLoop(target, logger, label = 'replay') {
  let stopped = false;
  let intervalId = null;
  async function sendTyping() {
    if (stopped || typeof target?.sendTyping !== 'function') return;
    try {
      await target.sendTyping();
    } catch (err) {
      if (logger?.warn) logger.warn('Failed to send Discord typing indicator', { label, error: err.message });
    }
  }
  // Discord typing indicators expire quickly, so refresh while ffmpeg and upload work is active.
  sendTyping();
  intervalId = setInterval(sendTyping, 6000);
  return () => {
    stopped = true;
    if (intervalId) clearInterval(intervalId);
  };
}

module.exports = {
  DEFAULT_ALLOWED_MENTIONS,
  firstAttachmentFromMessage,
  buildDiscordReplayMediaPayload,
  startDiscordTypingLoop,
};
