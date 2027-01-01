// Collects what the replay sidebar shows: who was driving, battery levels and nearby chat.
const io = require('../../../globals/io');
const roverManager = require('../../rovers/roverManager');
const { getActiveDrivers } = require('../../rovers/turnService');
const { getNickname } = require('../../access/nicknameService');
const { getRecentMessages } = require('../../chat/chatService');

function buildDriverBatterySnapshot(selectedRoverIds = []) {
  const activeDrivers = getActiveDrivers();
  const byId = new Map(roverManager.getRoster().map((rover) => [String(rover.id), rover]));
  const lines = [];
  for (const roverId of selectedRoverIds) {
    const socketId = activeDrivers[String(roverId)];
    if (!socketId) continue;
    const socket = io.sockets.sockets.get(socketId);
    const nickname = getNickname(socket) || socket?.data?.user?.username || String(socketId);
    const rover = byId.get(String(roverId));
    const roverName = rover?.name || roverId;
    const percent = rover?.batteryState?.percentDisplay;
    lines.push(`${nickname} driving ${roverName} (${Number.isFinite(percent) ? `${percent}%` : '--%'})`);
  }
  return lines;
}

function toSidebarMessage(msg) {
  return {
    ts: Number(msg.ts),
    nickname: String(msg.nickname || msg.discordUserName || 'user').trim().slice(0, 32) || 'user',
    text: String(msg.text || '').replace(/\s+/g, ' ').trim().slice(0, 120),
    role: String(msg.role || ''),
    fromDiscord: Boolean(msg.fromDiscord),
    roverId: msg.roverId ? String(msg.roverId) : '',
    roverColor: msg.roverColor ? String(msg.roverColor) : '',
  };
}

// A few messages from before the window are included so the chat does not start empty.
function buildChatEventsForWindow(startMs, endMs, limit = 22, preWindowCount = 10) {
  const messages = getRecentMessages(300, { includeSystem: false })
    .filter((msg) => Number.isFinite(msg?.ts))
    .map(toSidebarMessage);
  const beforeWindow = messages.filter((msg) => msg.ts < startMs).slice(-preWindowCount);
  const inWindow = messages.filter((msg) => msg.ts >= startMs && msg.ts <= endMs).slice(-limit);
  return [...beforeWindow, ...inWindow].sort((a, b) => a.ts - b.ts);
}

module.exports = { buildDriverBatterySnapshot, buildChatEventsForWindow };
