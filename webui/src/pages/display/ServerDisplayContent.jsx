// Server Display Content
// Purpose: Composes the passive room display route used as a third spectator-style page.
// Scope: Shows online names, rover driver/battery status, chat, replay overlays, reward overlays, and hidden audio.
import { useSettingsNamespace } from '../../core/settings/index.js';
import SpectatorSettings from '../../features/settings/SpectatorSettings/index.jsx';
import SpectatorReplayPopup from '../../features/settings/SpectatorSettings/ReplayPopup.jsx';
import { useSession } from '../../core/session/SessionContext.jsx';
import { useSpectatorMode } from '../../features/session/useSpectatorMode.js';
import useDefaultNickname from '../../features/session/useDefaultNickname.js';
import useUserIdentitySync from '../../features/session/useUserIdentitySync.js';
import RewardRunOverlay from '../../features/activities/RewardRunOverlay.jsx';
import OnlinePeopleStrip from './components/OnlinePeopleStrip.jsx';
import DisplayRoverGrid from './components/DisplayRoverGrid.jsx';
import DisplayChatFeed from './components/DisplayChatFeed.jsx';
import DisplayNoticeOverlay from './components/DisplayNoticeOverlay.jsx';
import DisplayPtzOperatorBadge from './components/DisplayPtzOperatorBadge.jsx';
import AlertFeed from '../../features/alerts/AlertFeed/index.jsx';

const VIEW_OPTIONS = [{ key: 'showReplayPopups', label: 'Replay popups' }];

export default function ServerDisplayContent() {
  const { session } = useSession();
  const { value: viewPreferences, save: saveViewPreferences, status: settingsStatus } = useSettingsNamespace(
    'displayPage',
    { showReplayPopups: true },
  );
  const updateViewPreference = (key, enabled) => saveViewPreferences({ [key]: enabled });
  const inLockdown = session?.mode === 'lockdown';

  useDefaultNickname();
  // This page is a passive room endpoint, but it still needs the same identity
  // heartbeat as /spectate and /mini so nickname cookies and spectator role sync
  // stay current when this laptop is left running for a long session.
  useUserIdentitySync();
  useSpectatorMode();

  if (inLockdown) {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-black text-[clamp(2.5rem,8vh,8rem)] font-black text-slate-200">
        Lockdown
      </div>
    );
  }

  return (
    <div className="display-page flex h-dvh w-full flex-col overflow-hidden bg-black text-slate-100">
      {/* Match the width-based size of scaled text-sm chat messages. Keep status
          readable on narrow panels even when chat needs a lower scale. */}
      <header className="shrink-0 text-[clamp(1.65rem,4.4vw,3.85rem)]">
        <div className="flex h-[1.15em] overflow-hidden pr-10">
          <OnlinePeopleStrip users={session?.users || []} roster={session?.roster || []} />
          <DisplayPtzOperatorBadge />
        </div>
        <DisplayRoverGrid roster={session?.roster || []} />
      </header>
      <div className="min-h-0 flex-1">
        <DisplayChatFeed />
      </div>
      <DisplayNoticeOverlay />
      <RewardRunOverlay />
      <AlertFeed scale={2} opacity={1}/>
      <SpectatorSettings options={VIEW_OPTIONS} preferences={viewPreferences} onToggle={updateViewPreference} />
      <SpectatorReplayPopup enabled={viewPreferences?.showReplayPopups !== false} ready={settingsStatus !== 'loading'} />
    </div>
  );
}
