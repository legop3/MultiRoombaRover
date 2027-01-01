// Audio Debug Log Hook
// Purpose: Logs the audio route's state to the console when the page is opened with ?debugAudio.
import { useCallback, useEffect, useRef, useState } from 'react';

export default function useAudioDebugLog({ audioRef, label, state }) {
  const [enabled] = useState(() => new URLSearchParams(window.location.search).has('debugAudio'));
  // Read through a ref so a changing gain does not give the logger a new
  // identity, which would restart the playback effects that depend on it.
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  });

  return useCallback(
    (event, meta = {}) => {
      if (!enabled) return;
      const audio = audioRef.current;
      const payload = {
        event,
        ts: Date.now(),
        roverLabel: label || null,
        ...stateRef.current,
        element: audio
          ? {
              muted: audio.muted,
              volume: audio.volume,
              paused: audio.paused,
              ended: audio.ended,
              readyState: audio.readyState,
              networkState: audio.networkState,
            }
          : null,
        ...meta,
      };
      console.log(`[AudioDebug] ${event} ${JSON.stringify(payload)}`);
    },
    [audioRef, enabled, label],
  );
}
