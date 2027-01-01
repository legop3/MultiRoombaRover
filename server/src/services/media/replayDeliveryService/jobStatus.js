// Tells browsers and rovers how a replay job is going.
const { allowsSpectatorMedia } = require('../../access/authService/spectatorMedia');
const { updateReplayStatus } = require('../replayEngineV2/cooldown');
const { normalizeReplaySources } = require('./replayJob');

const REPLAY_TUNE = [{ note: 72, duration: 8 }, { note: 76, duration: 8 }, { note: 79, duration: 16 }];

function createJobStatusEmitter({ io, logger, sanitizeMentions }) {
  function buildPayload(job, status, extra = {}) {
    return {
      jobId: job.id,
      status,
      title: job.title,
      requester: job.requester,
      requestedBy: job.requestedBy || null,
      sources: normalizeReplaySources(job.sources),
      message: extra.message ? sanitizeMentions(extra.message) : undefined,
      media: extra.media || undefined,
      ts: Date.now(),
    };
  }

  // Sound once per participating rover; a disconnected rover must not abort video creation.
  function playReplayTune(job) {
    const { issueCommand } = require('../../rovers/commandService');
    const roverIds = new Set(job.sources.filter((entry) => entry.type === 'rover').map((entry) => entry.id));
    for (const roverId of roverIds) {
      try {
        issueCommand(roverId, { type: 'song', song: { notes: REPLAY_TUNE } });
      } catch (err) {
        logger?.warn?.('Unable to play replay tune', { roverId, error: err.message });
      }
    }
  }

  function emit(job, status, extra = {}) {
    const payload = buildPayload(job, status, extra);
    updateReplayStatus(payload);
    if (status === 'accepted') playReplayTune(job);
    if (status === 'ready' && extra.media) {
      for (const socket of io.sockets.sockets.values()) {
        if (allowsSpectatorMedia(socket)) socket.emit('replay:ready', extra.media);
      }
    }
    if (status === 'failed') io.emit('replay:failed', payload);
    if (logger?.debug) logger.debug('Replay job status', { jobId: job.id, status });
    return payload;
  }

  return { emit };
}

module.exports = { createJobStatusEmitter };
