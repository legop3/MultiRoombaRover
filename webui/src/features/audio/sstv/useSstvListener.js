// Listens to one rover's microphone stream for SSTV and shares what it hears with the alert feed.
import { useEffect } from 'react';
import { listenForSstv } from './listen.js';
import { emitSstv } from './sstvEvents.js';

export default function useSstvListener({ audioRef, active, roverId }) {
  useEffect(() => {
    if (!active || !audioRef.current) return undefined;
    const stop = listenForSstv(audioRef.current, (message) => emitSstv({ ...message, roverId }));
    return () => {
      stop();
      // A picture still arriving can no longer finish.
      emitSstv({ type: 'end', complete: false, roverId });
    };
  }, [active, audioRef, roverId]);
}
