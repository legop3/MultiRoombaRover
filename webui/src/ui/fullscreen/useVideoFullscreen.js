// Hook: useVideoFullscreen
// Purpose: Toggles browser fullscreen for the desktop driver video and tracks exits made with Esc.
import { useCallback, useSyncExternalStore } from 'react';

function subscribe(onChange) {
  document.addEventListener('fullscreenchange', onChange);
  return () => document.removeEventListener('fullscreenchange', onChange);
}

const readFullscreen = () => Boolean(document.fullscreenElement);

export function useVideoFullscreen() {
  const active = useSyncExternalStore(subscribe, readFullscreen);

  const toggle = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      // Popups, alerts, and gates render outside the video, so the browser would hide
      // them if only the video element were fullscreen. DriverVideo covers the page instead.
      else await document.documentElement.requestFullscreen();
    } catch (error) {
      console.warn('Failed to toggle fullscreen', error);
    }
  }, []);

  return { active, supported: Boolean(document.fullscreenEnabled), toggle };
}
