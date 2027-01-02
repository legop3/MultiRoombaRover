// Direct-messages lockdown administrators when the replay drive needs attention.
const { getProblems } = require('../../../media/replayArchiveService');

const CHECK_MS = 15000;

module.exports = function startReplayArchiveWarnings({ client, getLockdownAdminIds, logger }) {
  let stopped = false;
  let timer = null;

  async function deliver() {
    try {
      // Problems stay listed until resolved, so one found while Discord is offline is sent later.
      if (client.isReady()) {
        for (const problem of getProblems()) {
          for (const adminId of new Set(getLockdownAdminIds())) {
            if (stopped) return;
            if (problem.attempted.has(adminId)) continue;
            // Marked before sending: someone with closed DMs must not be retried forever.
            problem.attempted.add(adminId);
            try {
              const user = await client.users.fetch(adminId);
              await user.send({ embeds: [{ title: problem.title, description: problem.description, color: 0xf59e0b }], allowedMentions: { parse: [] } });
            } catch (err) {
              logger.warn('Replay drive warning DM failed', { adminId, error: err.message });
            }
          }
        }
      }
    } catch (err) {
      logger.warn('Replay drive warnings failed', { error: err.message });
    } finally {
      if (!stopped) timer = setTimeout(deliver, CHECK_MS);
    }
  }

  deliver();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
};
