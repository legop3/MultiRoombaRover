// Speed Field
// Purpose: A speed setting that can be typed or dragged.
export default function SpeedField({ label, description, value, onChange, min = 0, max = 500, step = 5 }) {
  return (
    <label className="mx-auto block w-full max-w-lg rounded-sm bg-neutral-800/80 px-1.5 py-1">
      {/* The value field sits beside the label because users tune these settings by comparing
          the name and the numeric value together. Keeping them in one row prevents the number
          input from drifting across a wide settings panel. */}
      <div className="grid grid-cols-[minmax(0,1fr)_4.75rem] items-start gap-1.5 text-sm text-white">
        <span className="min-w-0 font-semibold text-white">{label}</span>
        <input
          type="number"
          min={min}
          max={max}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="w-full rounded-sm border border-neutral-600 bg-neutral-900 px-1 py-0.5 text-right text-xs font-mono text-white"
        />
      </div>
      {description && <p className="mt-0.5 text-xs leading-snug text-white">{description}</p>}
      <div className="mt-1 flex items-center gap-1.5">
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="h-2 min-w-0 flex-1 accent-emerald-400"
        />
        <span className="w-10 text-right text-xs font-mono text-white">{value}</span>
      </div>
    </label>
  );
}
