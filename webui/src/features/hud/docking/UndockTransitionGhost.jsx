// One-off animation that shows where the dock control went after undocking.
import { useEffect, useRef } from 'react';

export default function UndockTransitionGhost({ onFinish }) {
  const ghostRef = useRef(null);

  useEffect(() => {
    const element = ghostRef.current;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!element || reducedMotion || typeof element.animate !== 'function') {
      onFinish();
      return undefined;
    }

    /*
      This intentionally animates a disposable visual copy instead of trying to morph the
      centered action into the differently structured corner control. Moving left/top while
      scaling and fading is inexpensive, communicates where Dock moved, and needs no viewport
      measurements or persistent layout state.
    */
    const animation = element.animate(
      [
        {
          left: '50%',
          top: '50%',
          transform: 'translate(-50%, -50%) scale(1)',
          opacity: 1,
        },
        {
          left: 'calc(100% - 10rem)',
          top: '0',
          transform: 'translate(0, 0) scale(0.2)',
          opacity: 0,
        },
      ],
      {
        duration: 850,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      },
    );
    animation.onfinish = onFinish;

    return () => {
      animation.onfinish = null;
      animation.cancel();
    };
  }, [onFinish]);

  return (
    <div
      ref={ghostRef}
      className="pointer-events-none absolute z-40 flex w-[min(32rem,80%)] origin-top-left flex-col items-center gap-2 bg-emerald-950/90 px-8 py-7 text-center text-white shadow-2xl ring-2 ring-emerald-300/80"
      style={{ left: '50%', top: '50%', transform: 'translate(-50%, -50%) scale(1)' }}
      aria-hidden="true"
    >
      <strong className="text-3xl leading-tight">Rover docked</strong>
      <span className="text-lg font-semibold text-emerald-50">Dock control moved here</span>
    </div>
  );
}
