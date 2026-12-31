const history = require('../../../admin/networkHealth/history');

// Persist the Discord cursor alongside the incident. An outage can take down
// the bot connection too, so event-only delivery would lose the useful report.
module.exports = function startNetworkDelivery({ client, config, getLockdownAdminIds, logger }) {
  let stopped = false, timer;

  async function deliver() {
    try {
      if (!client.isReady()) return;
      const recipients = [...new Set(getLockdownAdminIds())];
      if (!recipients.length) return;
      for (const row of history.pending()) {
        if (stopped) break;
        const incident = JSON.parse(row.record);
        const previous = JSON.parse(row.delivery);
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
        if (/^https?:\/\//i.test(config.publicUrl || '')) embed.url = config.publicUrl.replace(/\/$/, '') + '/network?incident=' + incident.id;
        const payload = { embeds: [embed], allowedMentions: { parse: [] } };
        const deliveries = previous?.recipients || {};
        for (const id of recipients) {
          if (stopped) return;
          const last = deliveries[id];
          if (last?.updated === incident.updated && last.ended === incident.ended) continue;
          try {
            const user = await client.users.fetch(id);
            const dm = await user.createDM();
            const escalation = incident.impact && (!last?.impact || incident.wave > (last.wave || 0));
            let messageId = last?.messageId;
            if (messageId && !escalation) {
              try { await dm.messages.edit(messageId, payload); }
              catch (error) { if (error.code !== 10008) throw error; messageId = null; }
            }
            if (!messageId || escalation) messageId = (await dm.send(payload)).id;
            deliveries[id] = { messageId, updated: incident.updated, ended: incident.ended, impact: incident.impact, wave: incident.wave };
            // Advance each recipient independently so a closed DM cannot cause duplicate alerts.
            history.delivered(incident.id, { updated: 0, recipients: deliveries });
          } catch (error) { logger.warn('Network incident DM delayed', { adminId: id, error: error.message }); }
        }
        if (recipients.every(id => deliveries[id]?.updated === incident.updated && deliveries[id].ended === incident.ended)) {
          history.delivered(incident.id, { updated: incident.updated, ended: incident.ended, recipients: deliveries });
        }
      }
    } catch (error) { logger.warn('Network incident delivery delayed', { error: error.message }); }
    finally { if (!stopped) timer = setTimeout(deliver, 15000); }
  }
  deliver();
  return () => { stopped = true; clearTimeout(timer); };
};
