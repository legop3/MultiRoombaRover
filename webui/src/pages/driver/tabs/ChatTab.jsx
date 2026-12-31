// Mobile Chat Tab
// Purpose: Owns the mobile chat and compact supporting-card composition.
import ChatPanel from '../../../features/chat/ChatPanel/index.jsx';
import SocialButtonsGrid from '../../../features/community/SocialButtonsGrid.jsx';
import OverseerPreferencePanel from '../../../features/settings/OverseerPreferencePanel.jsx';
import RawUserPilePanel from '../../../features/community/RawUserPilePanel.jsx';
import { TabPanel } from '../../../ui/Tabs.jsx';
import { useSessionSelector } from '../../../core/session/SessionContext.jsx';
import { isFeatureEnabled } from '../../../lib/features.js';
import { themeGapClass, themeStackClass } from '../../../ui/themes/index.js';

export default function MobileChatTab() {
  const showOverseerPreferencePanel = useSessionSelector((state) => Boolean(state.session?.overseerVote?.votingEnabled));
  const showSocialButtons = useSessionSelector((state) => {
    /* Match the card's own gate so its absence cannot reserve an empty column. */
    const socials = Array.isArray(state.session?.socials) ? state.session.socials : [];
    return isFeatureEnabled(state, 'socials') && socials.length > 0;
  });

  return (
    <TabPanel id="chat">
      <div className={themeStackClass}>
        <ChatPanel />
        <div className={`grid items-start ${themeGapClass} ${showSocialButtons ? 'grid-cols-[minmax(0,1fr)_minmax(0,1fr)]' : 'grid-cols-[minmax(0,1fr)]'}`}>
          {showSocialButtons ? <SocialButtonsGrid /> : null}
          <div className={`flex min-w-0 flex-col ${themeGapClass} ${showSocialButtons ? '' : 'max-w-sm'}`}>
            {showOverseerPreferencePanel ? <OverseerPreferencePanel /> : null}
            <RawUserPilePanel hideNicknameForm compact />
          </div>
        </div>
      </div>
    </TabPanel>
  );
}
