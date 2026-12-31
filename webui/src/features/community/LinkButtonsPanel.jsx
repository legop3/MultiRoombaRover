// Link Buttons Panel
// Purpose: Shows the configured social links in the desktop driver layout.
import { useSessionSelector } from '../../core/session/SessionContext.jsx';
import { isFeatureEnabled } from '../../lib/features.js';
import SocialButtonsGrid from './SocialButtonsGrid.jsx';
import CardFrame from '../../ui/CardFrame.jsx';

export default function LinkButtonsPanel({ className = '', fillHeight = true }) {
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
