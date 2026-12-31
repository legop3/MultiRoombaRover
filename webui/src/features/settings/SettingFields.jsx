// Setting Fields
// Purpose: Shared rows for the settings panel so labels and controls line up the same way in every card.

export function SettingRow({ children, inline = false, className = '' }) {
  // Page settings are changed one row at a time, so each row gets a subtle container and a
  // max width. This keeps the label and control together instead of stretching them across
  // the full settings pane.
  return (
    <label
      className={`mx-auto flex w-full max-w-lg items-center gap-1.5 rounded-sm bg-neutral-800/80 px-1.5 py-1 text-sm text-white ${inline ? 'flex-row' : 'flex-col items-stretch @lg:flex-row @lg:items-center'} ${className}`}
    >
      {children}
    </label>
  );
}

export function SettingHelp({ children }) {
  // Helper text is still secondary, but it no longer uses the very small microcopy scale that
  // made the settings panel difficult to read from a normal driving distance.
  return <p className="mx-auto w-full max-w-lg text-xs leading-snug text-white">{children}</p>;
}

export function RangeSetting({ label, value, min = 0, max = 1, step = 0.01, displayValue, disabled = false, onChange }) {
  // Range settings need enough horizontal room for accurate pointer input, so the slider spans
  // the row while the current value stays beside the label for quick feedback.
  return (
    <label className="mx-auto block w-full max-w-lg rounded-sm bg-neutral-800/80 px-1.5 py-1 text-sm text-white">
      <div className="flex items-center justify-between gap-1.5">
        <span className="min-w-0 font-semibold text-white">{label}</span>
        <span className="rounded-sm bg-neutral-900 px-1 py-0.5 text-xs text-white">
          {displayValue ?? `${Math.round(value * 100)}%`}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={onChange}
        className="mt-1 w-full accent-emerald-500 disabled:opacity-50"
        disabled={disabled}
      />
    </label>
  );
}

export function CheckboxSetting({ label, checked, onChange }) {
  return (
    <SettingRow inline>
      <input
        type="checkbox"
        className="h-3.5 w-3.5 accent-emerald-500"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="font-semibold text-white">{label}</span>
    </SettingRow>
  );
}
