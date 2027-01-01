// HUD Fullscreen Toggle
// Purpose: Expands the desktop video and HUD to the whole screen, or returns to the page.
import { FaCompress, FaExpand } from 'react-icons/fa';
import { useVideoFullscreen } from '../../ui/fullscreen/useVideoFullscreen.js';

export default function FullscreenToggle({ podOpen }) {
  const { active, supported, toggle } = useVideoFullscreen();
  if (!supported) return null;

  const Icon = active ? FaCompress : FaExpand;
  const label = active ? 'Exit fullscreen' : 'Fullscreen video';
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={toggle}
      // Sit against the camera pod's left side. With the pod closed, chat takes that spot, so
      // move above the corner toggle instead. z-40 keeps it clickable over the docking shield.
      className={`pointer-events-auto absolute z-40 flex h-10 w-10 items-center justify-center rounded-tl-lg bg-black/60 text-white/75 hover:bg-black hover:text-white ${podOpen ? 'bottom-0 right-34' : 'bottom-10 right-0'}`}
    >
      <Icon className="text-sm" aria-hidden="true" />
    </button>
  );
}
