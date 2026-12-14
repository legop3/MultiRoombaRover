// Operator Mode Command
// Purpose: Handles mode updates from authorized operators through the shared command prefix.
// Scope: Validates mode values and applies mode changes with optional reason text.
function createModeCommand({ MODES, setMode, setAdminReason, sanitizeMentions }) {
  return async function handleModeCommand(message, tokens = []) {
    const next = String(tokens.shift() || '').toLowerCase();
    const reasonText = tokens.join(' ').trim();
    if (!Object.values(MODES).includes(next)) {
      await message.reply({ content: 'Invalid mode. Use one of: open, restricted, turns, admin, lockdown.', allowedMentions: { parse: [], repliedUser: false } });
      return;
    }
    try {
      const role = message.actor?.isLockdownAdmin ? 'lockdown' : 'admin';
      setMode(next, { data: { role, user: { username: `${message.transport}:${message.actor?.label || 'unknown'}` } } });
      if (reasonText) setAdminReason(reasonText, { by: message.actor?.id || null });
      await message.reply({ content: sanitizeMentions(`Mode set to ${next}.`), allowedMentions: { parse: [], repliedUser: false } });
    } catch (err) {
      await message.reply({ content: sanitizeMentions(`Failed to set mode: ${err.message}`), allowedMentions: { parse: [], repliedUser: false } });
    }
  };
}

module.exports = { createModeCommand };
