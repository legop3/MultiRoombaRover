// Dedicated Rover Audio Hook
// Purpose: Plays the rover's separate microphone stream, keeps its volume in step with the gain, and retries blocked autoplay.
import { useEffect, useRef, useState } from 'react';
import { startWhepPlayback } from '../whepPlayback.js';
import useServerUrl from '../useServerUrl.js';
import useWhepRestart from '../useWhepRestart.js';
import { clampLevel } from '../../../hooks/useAudioSettings.js';
import { AUDIO_RETRY_MS, DUCK_RELEASE_FADE_MS } from './constants.js';

export default function useDedicatedAudio({ audioRef, gain, logAudio, networkSource, source }) {
  const url = source?.url;
  const token = source?.token;
  const serverUrl = useServerUrl();
  const { restartToken, scheduleRestart } = useWhepRestart();
  const playIntervalRef = useRef(null);
  const volumeFadeFrameRef = useRef(null);
  const appliedVolumeRef = useRef(null);
  const [status, setStatus] = useState('idle');
  const [detail, setDetail] = useState(null);

  useEffect(
    () => () => {
      clearInterval(playIntervalRef.current);
      cancelAnimationFrame(volumeFadeFrameRef.current);
    },
    [],
  );

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl || !url) {
      logAudio('route/no-audio-url');
      appliedVolumeRef.current = null;
      return;
    }
    const targetVolume = clampLevel(gain);
    const currentVolume =
      appliedVolumeRef.current == null
        ? clampLevel(audioEl.volume)
        : appliedVolumeRef.current;
    if (volumeFadeFrameRef.current) {
      cancelAnimationFrame(volumeFadeFrameRef.current);
      volumeFadeFrameRef.current = null;
    }
    if (targetVolume > currentVolume) {
      const startedAt = performance.now();
      const from = currentVolume;
      const delta = targetVolume - from;
      const tick = (ts) => {
        const progress = Math.min(1, (ts - startedAt) / DUCK_RELEASE_FADE_MS);
        const next = from + delta * progress;
        audioEl.volume = next;
        appliedVolumeRef.current = next;
        if (progress < 1) {
          volumeFadeFrameRef.current = requestAnimationFrame(tick);
        } else {
          volumeFadeFrameRef.current = null;
        }
      };
      volumeFadeFrameRef.current = requestAnimationFrame(tick);
    } else {
      audioEl.volume = targetVolume;
      appliedVolumeRef.current = targetVolume;
    }
    logAudio('route/direct', { elementVolume: targetVolume });
  }, [audioRef, gain, logAudio, url]);

  useEffect(() => {
    if (!url || !audioRef.current) {
      return undefined;
    }
    return startWhepPlayback({
      networkSource,
      url: serverUrl(url),
      token,
      video: audioRef.current,
      audioOnly: true,
      // Dedicated rover audio historically retries only errors and failures.
      terminalStates: ['error', 'failed'],
      scheduleRestart,
      onStatus: (nextStatus, info) => {
        logAudio('audio/status', { nextStatus, info: info || null });
        setStatus(nextStatus);
        setDetail(info || null);
      },
      onError: (err) => {
        setStatus('error');
        setDetail(err.message);
      },
    });
  }, [
    audioRef,
    logAudio,
    networkSource,
    restartToken,
    scheduleRestart,
    serverUrl,
    token,
    url,
  ]);

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!url || !audioEl) {
      clearInterval(playIntervalRef.current);
      return undefined;
    }
    const shouldAttempt = ['connecting', 'connected', 'playing', 'paused'].includes(status);
    if (!shouldAttempt) {
      clearInterval(playIntervalRef.current);
      return undefined;
    }

    const attemptPlay = async () => {
      const target = audioRef.current;
      if (!target) return;
      target.muted = false;
      if (!target.paused && !target.ended) return;
      logAudio('retry/play-attempt');
      target
        .play()
        .then(() => {
          logAudio('retry/play-ok');
          setStatus((prev) =>
            ['error', 'failed', 'disconnected', 'closed'].includes(prev) ? prev : 'playing',
          );
          setDetail(null);
        })
        .catch((err) => {
          logAudio('retry/play-fail', { error: err?.message });
          setDetail((prev) => prev || err?.message || 'autoplay blocked');
        });
    };

    attemptPlay();
    playIntervalRef.current = setInterval(attemptPlay, AUDIO_RETRY_MS);

    return () => clearInterval(playIntervalRef.current);
  }, [audioRef, logAudio, status, url]);

  useEffect(() => {
    const audioEl = audioRef.current;
    if (!audioEl) return undefined;

    const handlePlay = () => {
      logAudio('element/play');
      setStatus((prev) => (prev === 'error' ? prev : 'playing'));
      setDetail(null);
    };
    const handlePause = () => {
      logAudio('element/pause');
      setStatus((prev) => {
        if (['error', 'failed', 'disconnected', 'closed', 'stopped'].includes(prev)) return prev;
        return 'paused';
      });
      setDetail((prev) => prev || 'paused');
    };
    const handleEnded = () => {
      logAudio('element/ended');
      setStatus((prev) => (prev === 'error' ? prev : 'stopped'));
      setDetail((prev) => prev || 'ended');
    };
    const handleError = () => {
      const { error } = audioEl;
      const message = error?.message || 'audio error';
      logAudio('element/error', { error: message });
      setStatus('error');
      setDetail(message);
    };
    const handleWaiting = () => logAudio('element/waiting');
    const handleCanPlay = () => logAudio('element/canplay');
    const handleStalled = () => logAudio('element/stalled');

    audioEl.addEventListener('play', handlePlay);
    audioEl.addEventListener('pause', handlePause);
    audioEl.addEventListener('ended', handleEnded);
    audioEl.addEventListener('error', handleError);
    audioEl.addEventListener('waiting', handleWaiting);
    audioEl.addEventListener('canplay', handleCanPlay);
    audioEl.addEventListener('stalled', handleStalled);

    return () => {
      audioEl.removeEventListener('play', handlePlay);
      audioEl.removeEventListener('pause', handlePause);
      audioEl.removeEventListener('ended', handleEnded);
      audioEl.removeEventListener('error', handleError);
      audioEl.removeEventListener('waiting', handleWaiting);
      audioEl.removeEventListener('canplay', handleCanPlay);
      audioEl.removeEventListener('stalled', handleStalled);
    };
  }, [audioRef, logAudio, url]);

  return { status, detail };
}
