// Writes the text posted with a Discord replay: title, requester, drivers and missing sources.
const { normalizeSearchText } = require('../../../helpers/text');
const { normalizeReplaySources } = require('./replayJob');

function createReplayCaptionBuilder({ io, rovers, getActiveDrivers, getNickname, sanitizeMentions }) {
  function buildReplayDriverLines(requester, sources = []) {
    const activeDrivers = getActiveDrivers();
    const roverSources = normalizeReplaySources(sources).filter((entry) => entry.type === 'rover');
    const requestedRoverIds = new Set(roverSources.map((entry) => String(entry.id)));
    const lines = [];
    requestedRoverIds.forEach((roverId) => {
      const socketId = activeDrivers?.[roverId];
      if (!socketId) return;
      const socket = io.sockets.sockets.get(socketId);
      const nickname = getNickname(socket) || socket?.data?.user?.username || socketId;
      const record = rovers.get(roverId);
      const roverName = record?.meta?.name || record?.id || roverId;
      const isAuthor = normalizeSearchText(nickname) === normalizeSearchText(requester);
      lines.push(`${nickname} was driving ${roverName}${isAuthor ? ' when they requested this' : ''}`);
    });
    return lines;
  }

  function buildDriverCaption() {
    const activeDrivers = getActiveDrivers();
    const roster = Array.from(rovers.values());
    if (!roster.length) return 'Drivers: no rovers online.';
    const entries = roster.map((record) => {
      const driverId = activeDrivers[record.id];
      if (!driverId) return `${record.meta?.name || record.id}: none`;
      const socket = io.sockets.sockets.get(driverId);
      const nickname = getNickname(socket) || socket?.data?.user?.username || driverId;
      return `${record.meta?.name || record.id}: ${nickname}`;
    });
    return `Drivers: ${entries.join(', ')}`;
  }

  function formatMissingSource(source) {
    const label = source?.label || `${source?.type}:${source?.id}`;
    return source?.reason ? `${label} (${source.reason})` : label;
  }

  function build({ job, usedSources = [], missingSources = [] }) {
    const lines = [`# ${job.title}`, '', `Requested by ${job.requester}.`];
    const driverLines = buildReplayDriverLines(job.requester, usedSources);
    if (driverLines.length) {
      lines.push('', ...driverLines);
    } else {
      lines.push(buildDriverCaption());
    }
    if (missingSources.length) {
      lines.push('', `Missing: ${missingSources.map(formatMissingSource).join(', ')}`);
    }
    return sanitizeMentions(lines.join('\n'));
  }

  return { build };
}

module.exports = { createReplayCaptionBuilder };
