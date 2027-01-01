// Visibility Gate Hook
// Purpose: Reports whether an element is on screen in a visible tab, so hidden video and camera feeds can stop using bandwidth.
import { useEffect, useRef, useState } from 'react';

export default function useVisibilityGate(enabled) {
  const containerRef = useRef(null);
  const [observedVisibility, setObservedVisibility] = useState(false);

  useEffect(() => {
    /*
      Some surfaces, notably /mini, intentionally keep video players warm while
      they are visually hidden. The explicit opt-out must bypass every part of
      this gate so those existing reconnect and rotation semantics do not change.
    */
    if (!enabled) {
      return undefined;
    }

    const container = containerRef.current;
    if (!container || typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }

    let intersectsViewport = true;
    const publishVisibility = () => {
      /*
        IntersectionObserver covers media scrolled or laid out outside the
        viewport, while the Page Visibility API covers an otherwise intersecting
        player in a background browser tab. Video should run only when both are
        true; dedicated rover audio is deliberately not connected to this state.
      */
      setObservedVisibility(intersectsViewport && document.visibilityState !== 'hidden');
    };
    const handlePageVisibilityChange = () => publishVisibility();

    document.addEventListener('visibilitychange', handlePageVisibilityChange);

    if (typeof IntersectionObserver !== 'function') {
      /*
        Page visibility is still a useful safe fallback on older browsers. We
        cannot reliably infer scroll clipping without IntersectionObserver, so
        the video remains active while the page itself is visible.
      */
      publishVisibility();
      return () => document.removeEventListener('visibilitychange', handlePageVisibilityChange);
    }

    const observer = new IntersectionObserver(
      ([entry]) => {
        intersectsViewport = Boolean(entry?.isIntersecting);
        publishVisibility();
      },
      {
        // Strict on purpose: do not pre-connect a feed before it reaches the viewport.
        root: null,
        rootMargin: '0px',
        threshold: 0,
      },
    );
    observer.observe(container);

    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', handlePageVisibilityChange);
    };
  }, [enabled]);

  /*
    Derive the opt-out directly instead of synchronizing it through an effect.
    That makes disabling the gate immediate and avoids an unnecessary render for
    /mini, whose behavior must remain permanently enabled.
  */
  return { containerRef, isVisible: enabled ? observedVisibility : true };
}
