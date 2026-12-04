const { MessageFlags } = require('discord.js');
const history = require('../../networkHealth/history');

// Persist the Discord cursor alongside the incident. An outage can take down
// the bot connection too, so event-only delivery would lose the useful report.
module.exports = function startNetworkDelivery({ client, config, discordConfig, fetchChannel, logger }) {
  let stopped = false, timer;
  const channelId = discordConfig.channels?.adminAlerts;
  async function deliver() {
    try {
      if (!channelId || !client.isReady()) return;
      for (const row of history.pending()) {
        if (stopped) break;
        const incident = JSON.parse(row.record);
        const previous = JSON.parse(row.delivery);
        const channel = await fetchChannel(channelId);
        if (!channel || stopped) break;
        const escalation = incident.impact && (!previous?.impact || (incident.wave || 0) > (previous.wave || 0));
        const role = escalation && !incident.ended && discordConfig.roles?.adminPing;
        const summary = [
          incident.endReason, incident.peak == null ? 'WAN reading unavailable' : 'Peak upload ' + incident.peak.toFixed(1) + ' / ' + incident.capacity + ' Mbps',
          incident.affected + ' users with observed interruptions · ' + incident.recovered + ' recovered',
          incident.assessment,
          incident.clusterAt && 'Impact observed <t:' + Math.floor(incident.clusterAt / 1000) + ':T>',
          incident.unconfirmed && incident.unconfirmed + ' WAN users with unconfirmed transport closures',
          incident.sources.join(', '),
          incident.ended && 'Duration ' + Math.ceil((incident.ended - incident.start) / 1000) + 's',
        ].filter(Boolean).join('\n');
        const embed = { title: incident.title, timestamp: new Date(incident.updated).toISOString(), description: summary.slice(0, 3500), color: incident.ended ? 0x64748b : incident.impact ? 0xef4444 : 0xf59e0b };
        if (/^https?:\/\//i.test(config.publicUrl || '')) embed.url = config.publicUrl.replace(/\/$/, '') + '/admin?section=network&incident=' + incident.id;
        const payload = { embeds: [embed], allowedMentions: { parse: [], roles: role ? [role] : [] } };
        let messageId = previous?.channel === channelId && previous.messageId;
        if (messageId && !escalation) {
          try { await channel.messages.edit(messageId, payload); }
          catch (error) { if (error.code !== 10008) throw error; messageId = null; }
        }
        if (!messageId || escalation) {
          const message = await channel.send({ ...payload, content: role ? '<@&' + role + '>' : undefined,
            flags: role ? undefined : MessageFlags.SuppressNotifications });
          if (messageId && escalation) {
            // The fresh message owns subsequent recovery edits and role mentions.
            await channel.messages.edit(messageId, { content: 'Viewer impact reported: ' + message.url, embeds: [], allowedMentions: { parse: [] } })
              .catch(error => logger.warn('Could not update earlier network advisory', { error: error.message }));
          }
          messageId = message.id;
        }
        history.delivered(incident.id, { updated: incident.updated, ended: incident.ended, impact: incident.impact, wave: incident.wave, channel: channelId, messageId });
      }
    } catch (error) { logger.warn('Network incident delivery delayed', { error: error.message }); }
    finally { if (!stopped) timer = setTimeout(deliver, 15000); }
  }
  deliver();
  return () => { stopped = true; clearTimeout(timer); };
};
