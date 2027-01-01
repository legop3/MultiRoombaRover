// Overseer Vote
// Purpose: Counts who currently wants the overseer running, one vote per person however many tabs they have open.
const io = require('../../../globals/io');
const { getRole } = require('../../access/roleService');
const { getMode, MODES } = require('../../access/modeManager');
const { settings } = require('./settings');

function buildVoteStatus() {
  const sockets = Array.from(io.sockets.sockets.values());
  let yesCount = 0;
  let noCount = 0;
  const votesByIdentity = new Map();
  const isEligibleVoter = (socket) => getRole(socket) !== 'spectator';

  sockets.forEach((socket) => {
    if (!isEligibleVoter(socket)) return;
    const identityKey = String(socket?.data?.userId || '').trim() || String(socket?.data?.cookieUserId || '').trim() || `socket:${socket.id}`;
    const pref = typeof socket?.data?.overseerEnabled === 'boolean' ? socket.data.overseerEnabled : true;
    const prev = votesByIdentity.get(identityKey);
    if (typeof prev === 'boolean') {
      // If one tab says "no", treat that user as "no" to avoid accidental override by stale tabs.
      votesByIdentity.set(identityKey, prev && pref);
      return;
    }
    votesByIdentity.set(identityKey, pref);
  });

  votesByIdentity.forEach((pref) => {
    if (pref) yesCount += 1;
    else noCount += 1;
  });

  const eligibleCount = votesByIdentity.size;
  const onlineCount = yesCount + noCount;
  let gatePassed = false;
  if (eligibleCount === 0) {
    gatePassed = settings.runWhileNoPeopleOnline;
  } else if (yesCount === noCount) {
    gatePassed = settings.tiebreakerEnable;
  } else {
    gatePassed = yesCount > noCount;
  }
  const votingEnabled = Boolean(settings.enabled && !settings.directAddressMode);
  return {
    // This flag is part of the public vote snapshot because the browser needs
    // to distinguish "the service is disabled in server config" from "the
    // service is available but currently stopped by votes or lockdown mode."
    // Without this explicit value, the UI can only infer stopped/running state
    // and will keep showing vote controls that cannot actually start anything.
    enabled: settings.enabled,
    runMode: settings.runMode,
    // Voting is only meaningful for the autonomous scheduler. Direct-address
    // mode is server-controlled and runs only after a user intentionally starts
    // a chat message with the configured overseer name, so the public vote UI
    // should hide instead of offering controls that do not affect execution.
    votingEnabled,
    yesCount,
    noCount,
    onlineCount,
    eligibleCount,
    gatePassed,
    running: Boolean(votingEnabled && gatePassed && getMode() !== MODES.LOCKDOWN),
  };
}

module.exports = { buildVoteStatus };
