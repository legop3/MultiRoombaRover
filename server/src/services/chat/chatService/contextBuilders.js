// Chat Context Builders
// Purpose: Builds normalized chat message/typing payloads and rover context snapshots.
// Scope: Encapsulates chat DTO construction and rover/driver metadata extraction.
const { v4: uuidv4 } = require('uuid');
const roverManager = require('../../rovers/roverManager');
const { getRole } = require('../../access/roleService');
const { getOperatingMode } = require('../../access/operatingModeService');
const { describeAssignment } = require('../../rovers/assignmentService');
const { getNickname } = require('../../access/nicknameService');
const ptzCameraService = require('../../media/ptzCameraService');

function resolveRoverId(socketId) {
  const primary = roverManager.getPrimaryRoverForSocket(socketId);
  if (primary) return primary;
  const assignment = describeAssignment(socketId);
  return assignment?.roverId || null;
}

function resolveRoverColors(roverId) {
  if (!roverId) return null;
  const record = roverManager.rovers.get(String(roverId));
  return record?.meta?.colors || null;
}

function resolveRoverName(roverId) {
  if (!roverId) return null;
  const record = roverManager.rovers.get(String(roverId));
  return record?.meta?.name || null;
}

function isPublicChatTargetId(roverId, socket = null) {
  return Boolean(roverId) && roverManager.canReplayRoverId(roverId, socket) === true;
}

function isPrivateClosedRoverId(roverId) {
  return Boolean(roverId) && !isPublicChatTargetId(roverId);
}

function normalizeProfileImageUrl(value) {
  const raw = String(value || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const protocol = String(parsed.protocol || '').toLowerCase();
    if (protocol !== 'http:' && protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

// Colors come straight from clients and are stored in shared history, so only
// the hex format produced by the browser color picker is accepted.
function normalizeColors(colors) {
  const textColor = colors?.textColor;
  return typeof textColor === 'string' && /^#[0-9a-f]{6}$/i.test(textColor) ? { textColor } : null;
}

function buildMessage(socket, text, meta = {}) {
  const roverId = meta.roverId || resolveRoverId(socket?.id);
  const roverColors = meta.roverColors ?? resolveRoverColors(roverId);
  const roverName = meta.roverName ?? resolveRoverName(roverId);
  const toolCalls = Array.isArray(meta.toolCalls)
    ? meta.toolCalls
        .map((entry) => {
          if (!entry || typeof entry !== 'object') return null;
          return {
            tool: String(entry.tool || '').trim() || 'unknown',
            status: String(entry.status || '').trim() || 'unknown',
            args: entry.args && typeof entry.args === 'object' ? entry.args : {},
            result: entry.result && typeof entry.result === 'object' ? entry.result : null,
            error: entry.error ? String(entry.error) : null,
            durationMs: Number.isFinite(entry.durationMs) ? Math.max(0, Math.round(entry.durationMs)) : null,
          };
        })
        .filter(Boolean)
    : null;
  return {
    id: uuidv4(),
    ts: Date.now(),
    socketId: socket?.id || null,
    nickname: meta.nickname || getNickname(socket) || null,
    role: meta.role || getRole(socket),
    operatingMode: socket ? getOperatingMode(socket) : null,
    operatingModeDisplay: socket ? ptzCameraService.getOperatingModeDisplay(socket.id) : null,
    roverId,
    roverName,
    roverColors,
    fromDiscord: Boolean(meta.fromDiscord),
    discordGuildId: meta.discordGuildId || null,
    discordGuildName: meta.discordGuildName || null,
    discordGuildIconUrl: meta.discordGuildIconUrl || null,
    discordChannelId: meta.discordChannelId || null,
    discordUserId: meta.discordUserId || null,
    discordUserName: meta.discordUserName || null,
    discordUserAvatarUrl: meta.discordUserAvatarUrl || null,
    profileImage: normalizeProfileImageUrl(meta.profileImage),
    colors: normalizeColors(meta.colors),
    text,
    toolCalls,
    tts: meta.tts || null,
    bot: Boolean(meta.bot),
    hidden: meta.hidden === true,
  };
}

function buildTypingPayload(socket, meta = {}) {
  const roverId = meta.roverId || resolveRoverId(socket?.id);
  const roverColors = meta.roverColors ?? resolveRoverColors(roverId);
  const roverName = meta.roverName ?? resolveRoverName(roverId);
  const socketId = socket?.id || null;
  const fromDiscord = Boolean(meta.fromDiscord);
  let typingId = meta.typingId || null;
  if (!typingId) {
    if (fromDiscord) {
      if (meta.discordUserId) typingId = `discord:${meta.discordUserId}`;
      else if (meta.discordUserName) typingId = `discord:${meta.discordUserName}`;
      else if (meta.nickname) typingId = `discord:${meta.nickname}`;
      else typingId = 'discord:unknown';
    } else if (socketId) typingId = `socket:${socketId}`;
    else if (meta.nickname) typingId = `socket:${meta.nickname}`;
    else typingId = 'socket:unknown';
  }
  return {
    id: uuidv4(),
    ts: Date.now(),
    typingId,
    isTyping: Boolean(meta.isTyping),
    socketId,
    nickname: meta.nickname || getNickname(socket) || null,
    role: meta.role || getRole(socket),
    operatingMode: socket ? getOperatingMode(socket) : null,
    operatingModeDisplay: socket ? ptzCameraService.getOperatingModeDisplay(socket.id) : null,
    roverId,
    roverName,
    roverColors,
    fromDiscord,
    discordGuildId: meta.discordGuildId || null,
    discordGuildName: meta.discordGuildName || null,
    discordGuildIconUrl: meta.discordGuildIconUrl || null,
    discordChannelId: meta.discordChannelId || null,
    discordUserId: meta.discordUserId || null,
    discordUserName: meta.discordUserName || null,
    discordUserAvatarUrl: meta.discordUserAvatarUrl || null,
  };
}

module.exports = {
  resolveRoverId,
  isPublicChatTargetId,
  isPrivateClosedRoverId,
  buildMessage,
  buildTypingPayload,
};
