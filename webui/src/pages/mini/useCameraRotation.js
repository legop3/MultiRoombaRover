// Camera Rotation Hook
// Purpose: Steps through the cameras (or fleet pages) and only switches once the next one has a picture.
import { useEffect, useRef, useState } from 'react';
import { ROTATE_MS } from './constants.js';

export default function useCameraRotation(keys, showFleet) {
  const [selected, setSelected] = useState(null);
  const current = keys.includes(selected) ? selected : keys[0];
  const [alternate, setAlternate] = useState(null);
  const following = keys[(keys.indexOf(current) + 1) % keys.length];
  const next = alternate && alternate.after === current && keys.includes(alternate.key) ? alternate.key : following;
  const afterNext = keys[(keys.indexOf(next) + 1) % keys.length];
  const standbyRef = useRef(null);
  const countdownRef = useRef(null);
  useEffect(() => {
    if (current !== selected) setSelected(current);
    if (next === current) return undefined;
    let timer;
    const switchWhenReady = () => {
      const pane = standbyRef.current;
      const video = pane?.querySelector('video');
      const image = pane?.querySelector('img');
      if (showFleet || video?.readyState >= 2 || (image?.complete && image.naturalWidth > 0)) {
        setAlternate(null);
        setSelected(next);
      } else if (afterNext !== current || following !== next) {
        // Give another camera a turn if this one failed to produce a frame.
        setAlternate({ after: current, key: afterNext === current ? following : afterNext });
      } else {
        timer = setTimeout(switchWhenReady, 500);
      }
    };
    const countdown = countdownRef.current?.animate(
      [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
      { duration: ROTATE_MS, easing: 'linear', fill: 'forwards' },
    );
    timer = setTimeout(switchWhenReady, ROTATE_MS);
    return () => {
      clearTimeout(timer);
      countdown?.cancel();
    };
  }, [current, selected, next, following, afterNext, showFleet]);

  return { current, next, standbyRef, countdownRef };
}
