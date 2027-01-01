// Discord Bus Event Integrations
// Purpose: Handles event-bus announcements to Discord channels.
// Scope: Processes supported event types and posts formatted messages/embeds.
const { EmbedBuilder, AttachmentBuilder } = require('discord.js');
const { buildUpdateEmbed } = require('../updateEmbed');
const { buildBatteryStatusEmbed, buildBatteryCaption } = require('../batteryEmbeds');
const { formatDuration } = require('./helpers');

const COLORS = { good: 0x4caf50, warn: 0xf0b651, bad: 0xe53935, help: 0xef4444, info: 0x2196f3 };

/*
  Alerts for the admin channel. `ping` mentions the admin role, `presence`
  refreshes the bot's status line, and `description` words the alert; battery
  alerts have none because they show the battery table instead.
*/
const ADMIN_ALERTS = {
  'rover.online': { color: COLORS.good, ping: true, presence: true, title: 'Rover Online', description: (p) => `${p?.roverId} is online.` },
  'rover.offline': { color: COLORS.bad, ping: true, presence: true, title: 'Rover Offline', description: (p) => `${p?.roverId} went offline.` },
  'rover.reboot.userRequested': {
    color: COLORS.warn,
    publicRoversOnly: true,
    title: 'User Rover Reboot Requested',
    description: (p) => `${p?.by || 'unknown user'} requested reboot for ${p?.roverName || p?.roverId || 'unknown rover'}.`,
  },
  'rover.dockGuard': {
    color: COLORS.warn,
    title: 'Dock Guard Triggered',
    description: (p) => `${p?.roverId} (${p?.reasonText || 'undocked'}) for ${formatDuration(p?.idleMs)}.`,
  },
  'rover.helpNeeded': {
    color: COLORS.help,
    ping: true,
    title: 'Rover Needs Help',
    description: (p) => `${p?.roverName || p?.roverId || 'Unknown rover'}: ${p?.reason || 'a sustained rover fault was detected'}.`,
  },
  'rover.helpCleared': {
    color: COLORS.good,
    title: 'Rover Help Cleared',
    description: (p) => `${p?.roverName || p?.roverId || 'Unknown rover'} no longer needs help.`,
  },
  'battery.warn': { color: COLORS.warn, ping: true },
  'battery.urgent': { color: COLORS.bad, ping: true },
  'battery.docked': { color: COLORS.info },
  'battery.undocked': { color: COLORS.info },
  'battery.charging.start': { color: COLORS.info },
  'battery.charging.stop': { color: COLORS.warn, presence: true },
  'battery.locked': { color: COLORS.warn, presence: true },
  'battery.unlocked': { color: COLORS.good, presence: true },
};

// No message of their own, but the bot's status line shows what they change.
const PRESENCE_ONLY = new Set(['mode.changed', 'globalObjective.updated', 'rover.locked', 'rover.unlocked', 'rovers.allUnlocked']);

function createBusEventHandler(deps) {
  const { logger, config, discordConfig, roverManager, rovers, schedulePresenceRotation, sendToChannel } = deps;
  async function announce({
    channelId,
    content,
    pingRoleId,
    prefixMentions = true,
    includeSiteUrl = true,
    color,
    title,
    description,
    embeds,
    files,
  }) {
    if (!channelId) return;
    const prefix = prefixMentions && pingRoleId ? `<@&${pingRoleId}> ` : '';
    const payloadEmbeds = Array.isArray(embeds) && embeds.length
      ? embeds
      : [buildUpdateEmbed(config, { title, description, color, includeSiteUrl })];
    await sendToChannel(channelId, `${prefix}${content || ''}`.trim(), { embeds: payloadEmbeds, files: Array.isArray(files) ? files : undefined }, { parse: [], roles: pingRoleId ? [pingRoleId] : [] }, !pingRoleId);
  }

  function announceAdminAlert(type, payload, alert) {
    const { adminAlerts } = discordConfig.channels || {};
    const pingRoleId = alert.ping ? discordConfig.roles?.adminPing || null : null;
    const message = alert.description
      ? { title: alert.title, description: alert.description(payload) }
      : {
        content: buildBatteryCaption(type, rovers.get(payload?.roverId || 'unknown')),
        embeds: [buildBatteryStatusEmbed({ color: alert.color, records: Array.from(rovers.values()) })],
      };
    announce({ channelId: adminAlerts, pingRoleId, color: alert.color, ...message });
    if (alert.presence) schedulePresenceRotation();
  }

  function handleBusEvent(event) {
    const { type, payload } = event || {};
    const channels = discordConfig.channels || {};
    const roles = discordConfig.roles || {};
    const roverId = payload?.roverId || null;
    const alert = ADMIN_ALERTS[type];
    // Closed private rovers stay out of public channels but still alert admins.
    if (roverId && !roverManager.canReplayRoverId(roverId) && (!alert || alert.publicRoversOnly)) return;

    if (alert) {
      announceAdminAlert(type, payload, alert);
      return;
    }
    if (PRESENCE_ONLY.has(type)) {
      schedulePresenceRotation();
      return;
    }

    switch (type) {
      case 'humanAlert.buttonPressed': {
        const imageBase64 = payload?.imageBase64 ? String(payload.imageBase64) : '';
        let attachment = null;
        if (imageBase64) {
          try {
            const imageBuffer = Buffer.from(imageBase64, 'base64');
            if (imageBuffer.length > 0) attachment = new AttachmentBuilder(imageBuffer, { name: 'human-alert-mosaic.jpg' });
          } catch (err) { logger.warn('Failed to decode human alert image for Discord', err.message); }
        }
        announce({
          channelId: channels.humanAlerts,
          pingRoleId: roles.humanAlertPing || null,
          content: payload?.message || 'Human alert button pressed.',
          embeds: [buildUpdateEmbed(config, { title: 'Human Alert Button Pressed', description: null, color: 0xe53935, includeSiteUrl: false })],
          files: attachment ? [attachment] : [],
          includeSiteUrl: false,
        });
        break;
      }
      // Replay requests are deliberately consumed by replayDeliveryService.
      // Discord registers only a preferred delivery provider, allowing the
      // same request to fall back locally without a second event subscriber.
      case 'buttonBox.discordStalkerPing': {
        const message = payload?.message ? String(payload.message) : 'Button box chaos reward triggered.';
        announce({
          channelId: channels.general,
          pingRoleId: roles.stalkerPing || null,
          content: message,
          color: 0xe91e63,
          title: 'Button Box',
          description: message,
          includeSiteUrl: false,
        });
        break;
      }
      case 'buttonBox.discordPingEveryone': {
        const message = payload?.message ? String(payload.message) : 'Button box chaos reward triggered.';
        sendToChannel(
          channels.general,
          `@everyone ${message}`.trim(),
          {
            embeds: [buildUpdateEmbed(config, { title: 'Button Box', description: message, color: 0xff3b30, includeSiteUrl: false })],
          },
          { parse: ['everyone'] },
          false,
        );
        break;
      }
      default:
        break;
    }
  }

  return { handleBusEvent };
}

module.exports = { createBusEventHandler };
