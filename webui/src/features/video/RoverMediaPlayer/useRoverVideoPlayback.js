// Rover Video Playback Hook
// Purpose: Plays the rover's WHEP video and unmutes it when the video stream is also the audio source.
import { useCallback, useEffect, useRef, useState } from 'react';
import { observeVideo } from '../networkTelemetry.js';
import { startWhepPlayback } from '../whepPlayback.js';
import useServerUrl from '../useServerUrl.js';
import useWhepRestart from '../useWhepRestart.js';
import { UNMUTE_RETRY_MS } from './constants.js';

export default function useRoverVideoPlayback({
  forceMute,
  hasDedicatedAudio,
  isVisible,
  logAudio,
  monitorViewing,
  networkSource,
  source,
  usingSnapshot,
}) {
  const url = source?.url;
  const token = source?.token;
  const enabled = isVisible && !usingSnapshot;
  const serverUrl = useServerUrl();
  const { restartToken, scheduleRestart } = useWhepRestart();
  const videoRef = useRef(null);
  const unmuteTimer = useRef(null);
  const [status, setStatus] = useState('idle');
  const [detail, setDetail] = useState(null);
  const [muted, setMuted] = useState(true);

  const monitored = Boolean(monitorViewing && enabled && url && networkSource);
  useEffect(
    () => (monitored ? observeVideo(videoRef.current, String(networkSource)) : undefined),
    [monitored, networkSource],
  );

  const ensurePlayback = useCallback(async () => {
    const video = videoRef.current;
    if (!video) return;
    try {
      video.muted = true;
      await video.play();
    } catch {
      // Autoplay might still be blocked; retry logic elsewhere will handle it.
    }
  }, []);

  const attemptUnmute = useCallback(
    (delay = 0) => {
      if (forceMute || hasDedicatedAudio) return;
      clearTimeout(unmuteTimer.current);

      const scheduleRetry = () => {
        clearTimeout(unmuteTimer.current);
        unmuteTimer.current = setTimeout(() => {
          if (!forceMute) {
            tryPlay();
          }
        }, UNMUTE_RETRY_MS);
      };

      const tryPlay = async () => {
        const video = videoRef.current;
        if (!video) return;
        try {
          await ensurePlayback();
          video.muted = false;
          await video.play();
          setMuted(false);
        } catch {
          video.muted = true;
          setMuted(true);
          scheduleRetry();
        }
      };

      unmuteTimer.current = setTimeout(tryPlay, delay);
    },
    [ensurePlayback, forceMute, hasDedicatedAudio],
  );

  useEffect(() => () => clearTimeout(unmuteTimer.current), []);

  useEffect(() => {
    if (status === 'playing') {
      attemptUnmute(0);
    }
  }, [status, attemptUnmute]);

  useEffect(() => {
    if (usingSnapshot) {
      setStatus('snapshot');
      setDetail(null);
    }
  }, [usingSnapshot]);

  useEffect(() => {
    if (!enabled || !url || !videoRef.current) {
      return undefined;
    }
    const resetMuteId = setTimeout(() => setMuted(true), 0);
    const stop = startWhepPlayback({
      networkSource,
      url: serverUrl(url),
      token,
      video: videoRef.current,
      receiveAudio: !hasDedicatedAudio,
      scheduleRestart,
      onStatus: (nextStatus, info) => {
        logAudio('video/status', { nextStatus, info: info || null });
        setStatus(nextStatus);
        setDetail(info || null);
        if (nextStatus === 'playing') ensurePlayback();
      },
      onError: (err) => {
        setStatus('error');
        setDetail(err.message);
      },
    });
    return () => {
      clearTimeout(resetMuteId);
      stop();
    };
  }, [
    enabled,
    url,
    token,
    restartToken,
    scheduleRestart,
    ensurePlayback,
    hasDedicatedAudio,
    logAudio,
    networkSource,
    serverUrl,
  ]);

  useEffect(() => {
    if (status === 'stopped' && url) {
      scheduleRestart();
    }
  }, [status, url, scheduleRestart]);

  return {
    videoRef,
    videoStatus: status,
    videoDetail: detail,
    videoMuted: forceMute || muted || hasDedicatedAudio,
  };
}
