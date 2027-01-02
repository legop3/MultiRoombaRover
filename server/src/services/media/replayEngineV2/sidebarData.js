// Collects what the replay sidebar and archive show: who was driving, battery levels and nearby chat.
const io = require('../../../globals/io');
const roverManager = require('../../rovers/roverManager');
const { getActiveDrivers } = require('../../rovers/turnService');
const { getNickname } = require('../../access/nicknameService');
const { getRecentMessages } = require('../../chat/chatService');

function getReplayDrivers(sources = []) {
  const activeDrivers = getActiveDrivers();
  const byId = new Map(roverManager.getRoster().map((rover) => [String(rover.id), rover]));
  return sources.filter((source) => source.type === 'rover').flatMap((source) => {
    const roverId = String(source.id);
    const socketId = activeDrivers[roverId];
    if (!socketId) return [];
    const socket = io.sockets.sockets.get(socketId);
    const rover = byId.get(roverId);
    return [{
      nickname: getNickname(socket) || socket?.data?.user?.username || String(socketId),
      roverId,
      roverName: rover?.name || roverId,
      roverColors: rover?.colors || null,
      batteryState: rover?.batteryState || null,
    }];
  });
}

// A few messages from before the window are included so the chat does not start empty.
function getReplayChat(startMs, endMs, preWindowCount = 20) {
  const messages = getRecentMessages(300, { includeSystem: false }).filter((message) => message.ts <= endMs);
  const firstInWindow = messages.findIndex((message) => message.ts >= startMs);
  const splitAt = firstInWindow === -1 ? messages.length : firstInWindow;
  return messages.slice(Math.max(0, splitAt - preWindowCount));
}

module.exports = { getReplayDrivers, getReplayChat };
