// Binding Row
// Purpose: Shows the key bound to one action and lets the user change it.
import { formatKeyLabel } from '../../../core/controls/keymapUtils.js';

export default function BindingRow({ action, value, isActive, onCaptureStart, onCancel, onCaptureKeyDown }) {
  // Binding rows are intentionally constrained and boxed: the action name, current key, and
  // change button are one interaction unit, so proximity matters more than stretching to fill
  // every available pixel in the surrounding sidebar.
  return (
    <div className="mx-auto grid w-full max-w-lg grid-cols-[minmax(0,1fr)_auto] items-center gap-1.5 rounded-sm bg-neutral-800/80 px-1.5 py-1 text-sm max-[420px]:grid-cols-1">
      <div className="min-w-0">
        <p className="font-semibold leading-snug text-white">{action.label}</p>
        <p className="mt-0.5 text-xs leading-snug text-white">{formatKeyLabel(value)}</p>
      </div>
      <div className="flex flex-wrap items-center justify-end gap-1 max-[420px]:justify-start">
        {/* The cancel button only appears during capture so the normal row stays compact, while
            the active row still gives users an obvious way out if they clicked Change by mistake. */}
        {isActive && (
          <button type="button" onClick={onCancel} className="button-danger px-1 py-0.5 text-xs">
            Cancel
          </button>
        )}
        <button
          type="button"
          onClick={onCaptureStart}
          onKeyDown={isActive ? onCaptureKeyDown : undefined}
          autoFocus={isActive}
          className={`${isActive ? 'rounded-md bg-emerald-500 px-1 py-0.5 text-emerald-950 hover:bg-emerald-400' : 'button-dark px-1 py-0.5'} text-xs font-medium transition-colors`}
        >
          {isActive ? 'Press a key...' : 'Change'}
        </button>
      </div>
    </div>
  );
}
