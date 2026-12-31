// User List Panel
// Purpose: Defines the User List Panel module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useSessionSelector } from '../../context/SessionContext.jsx';
import { isFeatureEnabled } from '../../lib/features.js';
import SocialButtonsGrid from '../SocialButtonsGrid/index.jsx';
import CardFrame from '../CardFrame/index.jsx';

export function LinkButtonsPanel({ className = '', fillHeight = true }) {
  const enabled = useSessionSelector((state) => isFeatureEnabled(state, 'socials'));

  /*
    This component is the actual Links panel shell. SocialButtonsGrid already
    hides the buttons when socials are disabled, but the shell must also hide
    itself so the UI does not leave an empty "Links!" card behind.
  */
  if (!enabled) return null;

  return (
    <CardFrame
      title="Links!"
      fillHeight={fillHeight}
      className={className}
      bodyClassName="flex flex-1 min-h-0 flex-col gap-0.5 text-base"
    >
      <SocialButtonsGrid className="flex-1 min-h-0" />
    </CardFrame>
  );
}
