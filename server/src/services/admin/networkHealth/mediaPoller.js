// Network Media Poller
// Purpose: Counts who is receiving each stream and records when a reader starts, leaves or is lost.
const mediaReaders = require('./mediaReaders');

const POLL_INTERVAL_MS = 3000;
const NO_TOTALS = { videoStreams: null, audioStreams: null, ptzStreams: null };

module.exports = function createMediaPoller(record) {
  let totals = NO_TOTALS;
  let previousReaders = null;
  let nextPoll = 0;
  let stopped = false;

  async function pollMedia() {
    nextPoll = Infinity;
    try {
      const { established, videoStreams, audioStreams, ptzStreams } = await mediaReaders.sample();
      if (stopped) return;
      totals = { videoStreams, audioStreams, ptzStreams };
      if (previousReaders) {
        for (const [id, reader] of established) {
          if (!previousReaders.has(id) && reader.page) record(reader.page, reader.lane + ':join', Date.now(), reader.source, reader.audio ? 'Audio reader' : 'Video reader');
        }
        for (const [id, reader] of previousReaders) {
          if (established.has(id) || !reader.page) continue;
          let kind = reader.endKind || 'unknown';
          if (!reader.endKind && !reader.page.socket && reader.page.reason === 'Page exited') kind = 'leave';
          else if (!reader.endKind && !reader.page.socket && ['ping timeout', 'transport error'].includes(reader.page.reason)) kind = 'drop';
          if (kind !== 'leave' && reader.closeEvidence === 'timeout') kind = 'timeout';
          record(reader.page, reader.lane + ':' + kind, Date.now(), reader.source, reader.closeEvidence || (reader.endKind ? 'Player reported ' + reader.endKind : reader.page.socket ? 'Reader disappeared' : reader.page.reason));
        }
      }
      previousReaders = established;
    }
    catch { previousReaders = null; totals = NO_TOTALS; }
    finally { nextPoll = performance.now() + POLL_INTERVAL_MS; }
  }

  return {
    pollIfDue: () => { if (performance.now() >= nextPoll) void pollMedia(); },
    totals: () => totals,
    stop: () => { stopped = true; },
  };
};
