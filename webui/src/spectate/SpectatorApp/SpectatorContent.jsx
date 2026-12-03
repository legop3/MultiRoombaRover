// Spectator Content
// Purpose: Defines the Spectator Content module and the local helpers/components used in this file.
// Scope: Keeps behavior unchanged while isolating this concern into a clear, single-responsibility unit.
import { useSession } from '../../context/SessionContext.jsx';
import { useSpectatorMode } from '../../hooks/useSpectatorMode.js';
import { useSettingsNamespace } from '../../settings/index.js';
import useDefaultNickname from '../../hooks/useDefaultNickname.js';
import useUserIdentitySync from '../../hooks/useUserIdentitySync.js';
import CardFrame from '../../components/CardFrame/index.jsx';
import ChatPanel from '../../components/ChatPanel/index.jsx';
import AlertFeed from '../../components/AlertFeed/index.jsx';
import GlobalObjectiveBanner from '../../components/GlobalObjectiveBanner/index.jsx';
import RoverQueuesPanel from '../../components/RoverQueuesPanel/index.jsx';
import RawUserPilePanel from '../../components/RawUserPilePanel/index.jsx';
import ButtonBoxPanel from '../../components/ButtonBoxPanel/index.jsx';
import RewardRunOverlay from '../../components/RewardRunOverlay/index.jsx';
import SpectatorReplayPopup from '../../components/SpectatorSettings/ReplayPopup.jsx';
import usePortraitLayout from './hooks/usePortraitLayout.js';
import RoverRow from './components/RoverRow.jsx';
import SecondaryRow from './components/SecondaryRow.jsx';
import LogsRow from './components/LogsRow.jsx';
import SpectatorSettings from '../../components/SpectatorSettings/index.jsx';

const VIEW_OPTIONS = [
  { key: 'showSidebar', label: 'Sidebar' },
  { key: 'showRovers', label: 'Rovers' },
  { key: 'showPtz', label: 'PTZ camera' },
  { key: 'showRoomCameras', label: 'Room cameras' },
  { key: 'showReplayPopups', label: 'Replay popups' },
];

const SPECTATOR_VIEW_DEFAULTS = {
  showReplayPopups: true,
  showSidebar: true,
  showRovers: true,
  showPtz: true,
  showRoomCameras: true,
};

export default function SpectatorContent() {
  const { session } = useSession();
  const { value: viewPreferences, save: saveViewPreferences, status: settingsStatus } = useSettingsNamespace(
    'spectatorPage',
    SPECTATOR_VIEW_DEFAULTS,
  );
  const inLockdown = session?.mode === 'lockdown';
  const canUseSpectatorAccess = session?.bandwidthSavings?.canUseExternalSpectatorAccess !== false;
  const spectatorAccessMode = session?.bandwidthSavings?.externalSpectatorAccess || 'on';
  useDefaultNickname();
  // The spectator route is not rendered through App.jsx, so it must opt into
  // the same persisted identity heartbeat here. That keeps the existing
  // cookie-backed identity and saved nickname behavior active without adding a
  // separate spectator identity path.
  useUserIdentitySync();
  useSpectatorMode();
  const isPortraitLayout = usePortraitLayout();
  const roster = session?.roster ?? [];
  // Treat absent keys as enabled so older settings cookies gain every new view
  // option by default instead of unexpectedly hiding parts of the page.
  const showSidebar = viewPreferences?.showSidebar !== false;
  const showRovers = viewPreferences?.showRovers !== false;
  const showPtz = viewPreferences?.showPtz !== false;
  const showRoomCameras = viewPreferences?.showRoomCameras !== false;
  const updateViewPreference = (key, enabled) => {
    saveViewPreferences((current) => ({ ...(current || {}), [key]: Boolean(enabled) }));
  };

  if (inLockdown) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black text-slate-200">
        <div className="surface max-w-md space-y-0.5 p-1 text-center text-sm">
          <p className="text-lg font-semibold text-white">Spectate disabled during lockdown.</p>
          <p className="text-slate-300">Please wait until the server leaves lockdown to view streams.</p>
        </div>
      </div>
    );
  }

  if (session && !canUseSpectatorAccess) {
    /*
      The server keeps this socket in the normal user role when external
      spectating is blocked. Rendering a full-page gate makes that intentional
      state obvious instead of showing an empty spectator shell that repeatedly
      fails to subscribe.
    */
    const message = spectatorAccessMode === 'admin'
      ? 'This external spectator identity needs admin approval before it can view the spectator page.'
      : spectatorAccessMode === 'verifiedOnly'
      ? 'This external spectator identity must be verified before it can view the spectator page.'
      : 'External spectator access is disabled on this server.';
    return (
      <div className="flex min-h-screen items-center justify-center bg-black text-slate-200">
        <div className="surface max-w-md space-y-0.5 p-1 text-center text-sm">
          <p className="text-lg font-semibold text-white">Spectate access required.</p>
          <p className="text-slate-300">{message}</p>
        </div>
      </div>
    );
  }

  const sidebarBody = isPortraitLayout
    ? 'grid h-full min-h-0 grid-cols-[minmax(12rem,1fr)_minmax(8rem,0.7fr)_minmax(22rem,1.9fr)_minmax(8rem,0.7fr)] gap-0.5 overflow-auto p-0.5'
    : 'grid h-full min-h-0 grid-cols-2 grid-rows-[minmax(0,3fr)_minmax(0,6fr)_minmax(0,1.5fr)] gap-0.5 overflow-hidden p-0.5';

  return (
    <div className="h-dvh overflow-hidden bg-black text-slate-100">
      <main className={`flex h-full gap-0.5 ${isPortraitLayout ? 'flex-col' : 'flex-row-reverse'}`}>
        {showSidebar ? <CardFrame
          key={isPortraitLayout ? 'top' : 'side'}
          hideHeader
          className="shrink-0"
          clipOverflow={false}
          bodyClassName={sidebarBody}
          resizable={isPortraitLayout ? ['bottom'] : ['left']}
          resizableKey={isPortraitLayout ? 'spectate-topbar' : 'spectate-sidebar'}
          defaultHeight={isPortraitLayout ? 'min(14rem, 36dvh)' : '100%'}
          defaultWidth={isPortraitLayout ? '100%' : '32vw'}
          maxHeight={isPortraitLayout ? '55vh' : '100%'}
          maxWidth={isPortraitLayout ? '100%' : '48vw'}
          minHeight={isPortraitLayout ? 80 : 0}
          minWidth={isPortraitLayout ? 0 : 180}
        >
          <div className="flex min-h-0 min-w-0 flex-col gap-0.5 overflow-auto">
            <GlobalObjectiveBanner layout="desktop" dismissable={false} className="text-sm" />
            <ButtonBoxPanel />
            <RawUserPilePanel hideNicknameForm hideHeader compact />
          </div>
          <div className="min-h-0 min-w-0 overflow-auto">
            <RoverQueuesPanel title="Rovers" />
          </div>
          <div className={isPortraitLayout ? 'min-h-0 min-w-0' : 'col-span-2 min-h-0 min-w-0'}>
            <ChatPanel allowSpectatorInput hideSpectatorNotice fillHeight />
          </div>
          <LogsRow className={isPortraitLayout ? 'min-h-0 overflow-auto' : 'col-span-2 min-h-0 overflow-auto'} />
        </CardFrame> : null}
        <section className="flex min-h-0 min-w-0 flex-1 flex-col gap-0.5 overflow-y-auto">
          {/*
            Conditional rendering is deliberate: CSS-only hiding would leave
            WHEP peer connections and snapshot socket subscriptions active.
            Unmounting delegates cleanup to the media components that own them.
          */}
          {showRovers || showPtz ? (
            <RoverRow roster={roster} showRovers={showRovers} showPtz={showPtz} />
          ) : null}
          {showRoomCameras ? <SecondaryRow /> : null}
        </section>
      </main>
      <SpectatorSettings options={VIEW_OPTIONS} preferences={viewPreferences} onToggle={updateViewPreference} />
      <AlertFeed />
      <RewardRunOverlay />
      <SpectatorReplayPopup enabled={viewPreferences?.showReplayPopups !== false} ready={settingsStatus !== 'loading'} />
    </div>
  );
}
