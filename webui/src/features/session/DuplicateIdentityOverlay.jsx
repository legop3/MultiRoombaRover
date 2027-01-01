// Duplicate Identity Overlay
// Purpose: Blocks an older non-verified driver tab after the server detects the same identity in another driver tab.
// Scope: Presents a driver-page-only message while leaving enforcement owned by the server.
import { useSessionSelector } from '../../core/session/SessionContext.jsx';
import Popup from '../../ui/Popup/index.jsx';

export default function DuplicateIdentityOverlay() {
  const duplicateIdentityBlock = useSessionSelector((state) => state.duplicateIdentityBlock);

  if (!duplicateIdentityBlock) {
    return null;
  }

  const message =
    typeof duplicateIdentityBlock?.message === 'string' && duplicateIdentityBlock.message.trim()
      ? duplicateIdentityBlock.message.trim()
      : 'This driver session is already active in another tab.';

  return (
    <Popup title="Another driver tab is already open" size="md" layer="critical" backdrop="solid" bodyClassName="p-1 text-center text-sm text-slate-300">
      <p>{message}</p>
    </Popup>
  );
}
