// Corner control that starts docking, and the instruction shown while docking assist is active.
import { FaChargingStation } from 'react-icons/fa';
import KeyPill from '../../../ui/KeyPill.jsx';
import ExpansionPanel from '../CornerPods/ExpansionPanel.jsx';

export default function DockAssistAction({ active, pending, controlsDisabled, error, dockKeyLabel, onDock, onCancel, cornerOffsetClass, open, onOpenChange, batterySeverity }) {
  const batteryUrgent = batterySeverity === 'urgent';
  const batteryLow = batterySeverity === 'low';
  // When the battery pod is collapsed its triangular reopen control owns the
  // outermost forty pixels. Docking uses the next top-edge slot in both open
  // and collapsed states so the two independent controls never overlap.
  const dockPositionClass = cornerOffsetClass === 'right-0' ? 'right-10' : cornerOffsetClass;
  if (active) {
    return (
      <div className="pointer-events-none absolute inset-0 z-60 flex items-center justify-center">
        {/* Once assist is active, the camera image is the user's task context. Centering this
            one-line instruction connects it to that view instead of leaving guidance beside the
            corner button that already completed its action. */}
        <div className="pointer-events-auto flex items-center gap-2 rounded-sm bg-cyan-950/60 p-1.5 text-cyan-50 shadow-xl ring-2 ring-cyan-200/90">
          <strong className="whitespace-nowrap text-sm">Dock assist is active, drive forward onto the dock.</strong>
          <button
            type="button"
            onClick={onCancel}
            disabled={controlsDisabled}
            className="bg-slate-800 px-2 py-1 text-xs font-bold text-white transition hover:bg-slate-700 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-cyan-200 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Cancel
          </button>
          {error ? <span className="text-xs font-semibold text-red-200">{error}</span> : null}
        </div>
      </div>
    );
  }

  return (
    <ExpansionPanel
      open={open}
      onOpenChange={onOpenChange}
      anchorClassName={`absolute top-0 ${dockPositionClass}`}
      panelAlign="right"
      panelClassName="flex items-start"
      openDirection="down"
      closeDirection="up"
      openLabel="Show rover docking control"
      closeLabel="Hide dock controls"
    >
      <div className="relative">
        <button
          type="button"
          aria-label="Start rover docking assist"
          disabled={pending || controlsDisabled}
          onClick={onDock}
          className={`flex items-center gap-1.5 rounded-bl-xl px-4 pb-2 pt-4 text-base font-bold shadow-xl ring-1 transition focus-visible:outline-hidden focus-visible:ring-2 disabled:cursor-wait disabled:opacity-75 ${
            batteryUrgent
              ? 'bg-red-950 text-red-50 ring-red-300/80 hover:bg-red-900 focus-visible:ring-red-200'
              : batteryLow
                ? 'bg-amber-950 text-amber-50 ring-amber-300/80 hover:bg-amber-900 focus-visible:ring-amber-200'
                : 'bg-indigo-950/60 text-indigo-50 ring-indigo-300/70 hover:bg-indigo-900 focus-visible:ring-indigo-200'
          }`}
        >
          <FaChargingStation className="shrink-0" aria-hidden="true" />
          <span>{pending ? 'Starting…' : batteryUrgent ? 'Dock now' : batteryLow ? 'Dock soon' : 'Dock rover'}</span>
          {dockKeyLabel && !pending ? <KeyPill label={dockKeyLabel} /> : null}
        </button>
      </div>
      {error ? <div className="mt-2 max-w-64 bg-red-950/90 px-3 py-2 text-sm font-semibold text-red-100">{error}</div> : null}
    </ExpansionPanel>
  );
}
