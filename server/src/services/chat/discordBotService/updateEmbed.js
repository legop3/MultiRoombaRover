// Discord Update Embed
// Purpose: Builds the standard embed used for announcements and simple command replies.
const { EmbedBuilder } = require('discord.js');

function buildUpdateEmbed(config, { title, description, color, includeSiteUrl = true }) {
  const publicUrl = includeSiteUrl && config.publicUrl ? String(config.publicUrl) : '';
  const body = [description, publicUrl].filter(Boolean).join('\n\n');
  const embed = new EmbedBuilder().setTitle(title || 'Update').setColor(color || 0x2196f3).setTimestamp(new Date());
  if (body) embed.setDescription(body);
  return embed;
}

module.exports = { buildUpdateEmbed };
