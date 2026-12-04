import { reportPlaybackFailure, reportReaderEnd } from './networkTelemetry.js';
import { WhepPlayer } from './whepPlayer.js';

export const RESTART_DELAY_MS = 2000;

const TERMINAL_STATES = ['error', 'failed', 'disconnected', 'closed'];

// A mounted effect owns exactly one connection. Invalidate its callbacks before
// stopping it so a late rejection or cleanup status cannot restart old media.
export function startWhepPlayback({ onStatus, onError, scheduleRestart, networkSource, terminalStates = TERMINAL_STATES, ...options }) {
  let active = true;
  // A playback instance can share an authorization token with another player.
  // Carry an instance ID through WHEP auth to correlate the exact reader's exit.
  const instance = globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
  const url = new URL(options.url, window.location.href);
  url.searchParams.set('networkReader', instance);
  let interrupted = false;
  let established = false;
  const player = new WhepPlayer({
    ...options, url: url.href,
    onStatus: (status, detail) => {
      if (!active) return;
      if (status === 'connected' || status === 'playing') established = true;
      if (!interrupted && terminalStates.includes(String(status).toLowerCase())) {
        if (!established) reportPlaybackFailure(networkSource);
        interrupted = true;
        reportReaderEnd(instance, 'drop');
      }
      onStatus(status, detail);
      if (terminalStates.includes(String(status || '').toLowerCase())) scheduleRestart();
    },
  });
  player.start().catch((error) => {
    if (!active) return;
    if (!established && !interrupted) reportPlaybackFailure(networkSource);
    onError(error);
    scheduleRestart();
  });
  return () => {
    active = false;
    if (!interrupted) reportReaderEnd(instance, 'leave');
    player.stop();
  };
}
