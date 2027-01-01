// Prompt shown over the video while the rover sits on its dock.
import { useState } from 'react';
import KeyPill from '../../../ui/KeyPill.jsx';

export default function DockedAction({ driveKeyLabel, pending, controlsDisabled, error, onUndock }) {
  const [hidden, setHidden] = useState(false);
  const waitingForTurn = controlsDisabled && !pending;

  /* The dismissal belongs to this mounted docked episode. DockingHud unmounts
     this component when the rover leaves the base, and its roverId key remounts
     it for a different assignment, so no persistence or reset effect is needed. */
  const mainToneClass = waitingForTurn
    ? 'cursor-not-allowed bg-slate-950/95 ring-slate-400/70'
    : 'bg-emerald-950/90 ring-emerald-300/80 hover:bg-emerald-900/95 focus-visible:ring-emerald-200 disabled:cursor-wait disabled:opacity-75';
  const hideToneClass = waitingForTurn
    ? 'bg-slate-950/95 ring-slate-400/70 hover:bg-slate-900'
    : 'bg-emerald-950/90 ring-emerald-300/80 hover:bg-emerald-900/95 focus-visible:ring-emerald-200';
  const toggleClass = `pointer-events-auto absolute left-1/2 -translate-x-1/2 rounded-b-lg px-6 py-1.5 text-sm font-bold text-white shadow-xl ring-2 transition focus-visible:outline-hidden focus-visible:ring-4 ${hideToneClass}`;

  // Keep a small reopen control on the video's top edge; pending undocking
  // still reveals the prompt so progress remains visible after a keybind action.
  if (hidden && !pending) {
    return (
      <button
        type="button"
        aria-label="Show docked rover controls"
        aria-expanded={false}
        onClick={() => setHidden(false)}
        className={`${toggleClass} top-0 z-30`}
      >
        Show
      </button>
    );
  }

  return (
    <>
      {/* The docked shield is owned by the dismissible action so hiding the
          prompt also reveals the video and ordinary HUD instead of leaving an
          unexplained dark, input-blocking layer behind. */}
      <div className="pointer-events-auto absolute inset-0 z-25 bg-black/75" aria-hidden="true" />
      <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-6">
        <div className="relative w-[min(32rem,80%)]">
          <button
            type="button"
            disabled={pending || controlsDisabled}
            onClick={onUndock}
            className={`pointer-events-auto flex w-full flex-col items-center gap-2 px-8 py-7 text-center text-white shadow-2xl ring-2 transition focus-visible:outline-hidden focus-visible:ring-4 ${mainToneClass}`}
          >
            <strong className="text-3xl leading-tight">{pending ? 'Undocking…' : 'Your rover is docked'}</strong>
            {pending ? (
              null
            ) : waitingForTurn ? (
              /* A disabled action must explain the ownership constraint instead of
                 continuing to advertise a click and keybind that cannot succeed. */
              <span className="text-lg font-semibold leading-snug text-slate-300">
                Wait for your turn to undock.
              </span>
            ) : (
              <span className="text-lg font-semibold leading-snug text-emerald-50">
                Click here
                {driveKeyLabel ? (
                  <>
                    {' '}or press <KeyPill label={driveKeyLabel} />
                  </>
                ) : null}
                {' '}to undock and drive the rover
              </span>
            )}
            {error ? <span className="text-sm font-semibold text-red-200">{error}</span> : null}
          </button>
          {!pending ? (
            <button
              type="button"
              aria-label="Hide docked rover controls"
              aria-expanded={true}
              onClick={() => setHidden(true)}
              className={`${toggleClass} top-full`}
            >
              Hide
            </button>
          ) : null}
        </div>
      </div>
    </>
  );
}
