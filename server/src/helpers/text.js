// Text Helpers
// Purpose: Small string clean-up functions shared by chat, commands, Discord and replays.
function normalizeText(value) {
  return String(value || '').trim();
}

function collapseWhitespace(value) {
  return normalizeText(value).replace(/\s+/g, ' ');
}

function normalizeSearchText(value) {
  return collapseWhitespace(value).toLowerCase();
}

function compactJoin(parts, separator = ', ') {
  return (Array.isArray(parts) ? parts : []).map(normalizeText).filter(Boolean).join(separator);
}

// Text typed by users is repeated into Discord, so anything that would ping a
// person, role or channel is replaced before it can leave the server.
function sanitizeMentions(text) {
  return String(text || '')
    .replace(/<(@[!&]?\d+|#\d+)>/g, '[ping removed]')
    .replace(/@everyone/gi, '[everyone]')
    .replace(/@here/gi, '[here]');
}

module.exports = {
  normalizeText,
  collapseWhitespace,
  normalizeSearchText,
  compactJoin,
  sanitizeMentions,
};
