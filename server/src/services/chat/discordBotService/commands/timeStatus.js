// Discord Time Status Command
// Purpose: Handles the configured time-status shortcut to show timezone snapshots.
const { buildUpdateEmbed } = require('../updateEmbed');
const { buildWorldClock } = require('../../../../helpers/worldClock');

function createTimeStatusCommand({ config }) {
  return async function handleTimeStatusCommand(message) {
    const { serverTimezone, lines } = buildWorldClock(config);
    const embed = buildUpdateEmbed(config, { title: 'Time Status', description: lines.join('\n') });
    embed.setFooter({ text: `Server local timezone: ${serverTimezone}` });
    await message.reply({ embeds: [embed], allowedMentions: { parse: [], repliedUser: false } });
  };
}

module.exports = { createTimeStatusCommand };
