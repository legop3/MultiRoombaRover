// Web Chat Command Transport
// Purpose: Renders status-oriented operator commands as the same plain text web chat expects.
// Scope: Avoids importing Discord.js merely to flatten an embed back into text.
const { resolveRoverSelector } = require('./commands/resolvers');
const { buildWorldClock } = require('../../../helpers/worldClock');

function createWebTransportHandlers({ rovers, roverManager, config, publicUrl = '' }) {
  return {
    async status(message, roverId) {
      const resolved = roverId ? resolveRoverSelector(roverId, rovers) : null;
      if (roverId && resolved?.error) return message.reply(`Rover Status\n\n${resolved.error}`);
      const records = roverId
        ? [resolved.record]
        : Array.from(rovers.values()).filter((entry) => roverManager.canReplayRoverId(entry?.id));
      if (!records.length) return message.reply('Rover Battery Status\n\nNo rovers online.');

      // This mirrors the human-readable content of the established Discord
      // battery embed while remaining a plain transport-neutral chat result.
      const fields = records.map((record) => {
        const sensors = record.lastSensor?.decoded || record.lastSensor?.sensors || {};
        const battery = record.batteryState || {};
        const name = record.meta?.name || record.id;
        const docked = record?.roverState?.docked === true;
        const chargingLabel = String((record?.roverState?.battery?.charging == null ? 'unknown' : record.roverState.battery.charging ? 'charging' : 'not charging'));
        const charging = record?.roverState?.battery?.charging === true;
        const lockLabel = record.locked ? `locked${record.lockReason ? ` (${record.lockReason})` : ''}` : 'unlocked';
        const charge = battery.charge != null && battery.capacity != null ? `${battery.charge}/${battery.capacity}mAh` : 'n/a';
        const percent = battery.percentDisplay != null ? `${battery.percentDisplay}%` : 'n/a';
        return [
          name,
          `Dock: ${docked ? 'docked' : 'undocked'}`,
          `Charging: ${charging ? `charging (${chargingLabel})` : 'not charging'}`,
          `Battery: ${charge} (${percent})`,
          `Voltage: ${sensors?.voltageMv == null ? 'n/a' : `${(sensors.voltageMv / 1000).toFixed(2)}V`}`,
          `Current: ${sensors?.currentMa == null ? 'n/a' : `${sensors.currentMa}mA`}`,
          `OI: ${String(sensors?.oiMode?.label || 'unknown').toLowerCase()}`,
          `Lock: ${lockLabel}`,
        ].join('\n');
      });
      return message.reply(['Rover Battery Status', ...fields].join('\n\n'));
    },
    async timeStatus(message) {
      const { serverTimezone, lines } = buildWorldClock(config);
      const siteLink = publicUrl ? `\n\n${publicUrl}` : '';
      return message.reply(`Time Status\n${lines.join('\n')}${siteLink}\n\nServer local timezone: ${serverTimezone}`);
    },
  };
}

module.exports = { createWebTransportHandlers };
