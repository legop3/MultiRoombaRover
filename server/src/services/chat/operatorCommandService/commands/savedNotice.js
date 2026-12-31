// Operator Saved Notice Command
// Purpose: Shows, updates or clears one saved notice (the global objective or the admin mode reason).
// Scope: Anyone may read a notice; only admins may change it.
const allowedMentions = { parse: [], repliedUser: false };

function createSavedNoticeCommand({ label, noun, get, set, clear, sanitizeMentions }) {
  const lowerLabel = `${label[0].toLowerCase()}${label.slice(1)}`;
  return async function handleSavedNoticeCommand(message, tokens) {
    const reply = (content) => message.reply({ content, allowedMentions });
    const query = tokens.join(' ').trim();
    if (!query) {
      const notice = get();
      await reply(notice?.text ? `${label}: ${sanitizeMentions(notice.text)}` : `No ${lowerLabel} set.`);
      return;
    }
    if (!message.actor?.isAdmin) {
      await reply(`Only admins can update the ${lowerLabel}.`);
      return;
    }
    try {
      const meta = { by: message.actor?.id || null };
      if (query.toLowerCase() === 'clear') {
        clear(meta);
        await reply(`${label} cleared.`);
      } else {
        set(query, meta);
        await reply(sanitizeMentions(`${label} set: ${query}`));
      }
    } catch (err) {
      await reply(sanitizeMentions(`Failed to update ${noun}: ${err.message}`));
    }
  };
}

module.exports = { createSavedNoticeCommand };
