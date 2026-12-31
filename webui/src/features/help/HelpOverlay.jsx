// Help Overlay
// Purpose: Defines the Help Overlay module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useControlSelector } from '../../core/controls/index.js';
import HelpContentView from './HelpContentView.jsx';
import Popup from '../../ui/Popup/index.jsx';

export default function HelpOverlay({ visible, layout, onClose, showOnLoad, onToggleShowOnLoad }) {
  const keymap = useControlSelector((control) => control.state.keymap);

  if (!visible) return null;

  const handleCheckbox = (event) => {
    const keepShowing = !event.target.checked;
    onToggleShowOnLoad?.(keepShowing);
  };

  return (
    <Popup
      title="Help & controls"
      size="xl"
      onClose={onClose}
      actions={(
        <label className="flex items-center gap-0.5 text-[0.8rem] text-slate-300">
          <input
            type="checkbox"
            checked={!showOnLoad}
            onChange={handleCheckbox}
            className="accent-cyan-500"
          />
          <span>Don&apos;t show again</span>
        </label>
      )}
    >
      <HelpContentView layout={layout} keymap={keymap || {}} />
    </Popup>
  );
}
