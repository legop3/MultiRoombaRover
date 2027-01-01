// Select Field
// Purpose: A labelled dropdown styled like the calibration sliders so both read as one group.
export default function SelectField({ label, description, value, options, onChange }) {
  return (
    <label className="mx-auto block w-full max-w-lg rounded-sm bg-neutral-800/80 px-1.5 py-1">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5 text-sm text-white">
        <span className="min-w-0 font-semibold">{label}</span>
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="rounded-sm border border-neutral-600 bg-neutral-900 px-1 py-0.5 text-sm text-white"
        >
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
      {description && <p className="mt-0.5 text-xs leading-snug text-white">{description}</p>}
    </label>
  );
}
