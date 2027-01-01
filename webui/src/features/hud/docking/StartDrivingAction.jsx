// Prompt shown when the rover is off its dock but not in driving mode.
import KeyPill from '../../../ui/KeyPill.jsx';

export default function StartDrivingAction({ autoDocking, driveKeyLabel, pending, controlsDisabled, error, onResumeDriving }) {
  const waitingForTurn = controlsDisabled && !pending;

  return (
    <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center p-6">
      <button
        type="button"
        disabled={pending || controlsDisabled}
        onClick={onResumeDriving}
        className={`pointer-events-auto flex w-[min(30rem,80%)] flex-col items-center gap-2 px-7 py-6 text-center text-white shadow-2xl ring-2 transition focus-visible:outline-hidden focus-visible:ring-4 ${
          waitingForTurn
            ? 'cursor-not-allowed bg-slate-950/95 ring-slate-400/70'
            : 'bg-amber-950/90 ring-amber-300/80 hover:bg-amber-900/95 focus-visible:ring-amber-200 disabled:cursor-wait disabled:opacity-75'
        }`}
      >
        <strong className="text-3xl leading-tight">
          {pending ? 'Starting driving…' : autoDocking ? 'Rover is docking itself' : 'Start driving'}
        </strong>
        {pending ? null : waitingForTurn ? (
          /* Show the hardware state without offering control outside the user's turn. */
          <span className="text-lg font-semibold leading-snug text-slate-300">
            Wait for your turn to start driving.
          </span>
        ) : (
          <span className="text-lg font-semibold leading-snug text-amber-50">
            Click here
            {driveKeyLabel ? (
              <>
                {' '}or press <KeyPill label={driveKeyLabel} />
              </>
            ) : null}
            {' '}{autoDocking ? 'to stop automatic docking and resume driving' : 'to enter driving mode'}
          </span>
        )}
        {error ? <span className="text-sm font-semibold text-red-200">{error}</span> : null}
      </button>
    </div>
  );
}
