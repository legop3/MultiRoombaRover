// Main Application Shell
// Purpose: Composes the primary rover control interface and page-level layout. Scope: Orchestrates high-level panels, overlays, and feature modules for the default route.
import RoomAudioPlayer from '../../features/audio/RoomAudioPlayer.jsx';
import { useCallback, useEffect, useRef, useState } from 'react';
import AlertFeed from '../../features/alerts/AlertFeed/index.jsx';
import {
  ControlSystemProvider,
  KeyboardInputManager,
  GamepadInputManager,
} from '../../core/controls/index.js';
import ModeGateOverlay from '../../features/session/ModeGateOverlay.jsx';
import TurnAlertListener from '../../features/alerts/TurnAlertListener.jsx';
import { useSettingsNamespace } from '../../core/settings/index.js';
import HelpOverlay from '../../features/help/HelpOverlay.jsx';
import QuickstartOverlay from '../../features/help/QuickstartOverlay.jsx';
import useDefaultNickname from '../../features/session/useDefaultNickname.js';
import useUserIdentitySync from '../../features/session/useUserIdentitySync.js';
import useIncomingInterInstanceTransfer from '../../features/instances/useIncomingInterInstanceTransfer.js';
import RewardRunOverlay from '../../features/activities/RewardRunOverlay.jsx';
import SocketConnectionPill from '../../features/session/SocketConnectionPill.jsx';
import DuplicateIdentityOverlay from '../../features/session/DuplicateIdentityOverlay.jsx';
import {
  DEFAULT_PAGE_THEME_KEY,
  themeGapClass,
  usePageThemeClass,
} from '../../ui/themes/index.js';
import useLayoutMode from '../../hooks/useLayoutMode.js';
import { DriverHelpProvider } from './DriverHelpContext.jsx';
import { LayoutProvider } from '../../core/LayoutContext.jsx';
import DriverLayoutRoot from './layouts/DriverLayoutRoot.jsx';

/* Driver-page compositions live under layouts/driver. App retains only global providers, overlays, and route-level state. */
function DriverPageRoot() {
  const layout = useLayoutMode();
  const { value: pageSettings } = useSettingsNamespace('page', {
    backgroundTheme: DEFAULT_PAGE_THEME_KEY,
  });
  // Resolve the cookie value through the shared catalog before painting the page. This prevents
  // an obsolete or hand-edited key from stripping the background class from every exposed seam.
  const pageBackgroundClass = usePageThemeClass(pageSettings?.backgroundTheme);

  return (
    <div className={`${pageBackgroundClass} text-slate-100`}>
      <DriverPageContent layout={layout} />
    </div>
  );
}

function DriverPageContent({ layout }) {
  useDefaultNickname();
  useIncomingInterInstanceTransfer();
  useUserIdentitySync({ identitySurface: 'driver' });

  const {
    value: helpSettings,
    save: saveHelpSettings,
  } = useSettingsNamespace('help', { showOnLoad: true });
  const {
    value: quickstartSettings,
    status: quickstartStatus,
    save: saveQuickstartSettings,
  } = useSettingsNamespace('quickstart', { showOnLoad: true });
  const [helpVisible, setHelpVisible] = useState(false);
  const [quickstartVisible, setQuickstartVisible] = useState(false);

  // Decide first-run visibility once, when settings finish loading. Later preference
  // changes (e.g. toggling "Don't show again") must not re-open or force-close the dialog.
  const quickstartInitializedRef = useRef(false);
  useEffect(() => {
    if (quickstartStatus !== 'ready') return;
    if (quickstartInitializedRef.current) return;
    quickstartInitializedRef.current = true;
    setQuickstartVisible(quickstartSettings?.showOnLoad !== false);
  }, [quickstartStatus, quickstartSettings?.showOnLoad]);

  const openHelp = useCallback(() => {
    setHelpVisible(true);
  }, []);
  const closeHelp = useCallback(() => {
    setHelpVisible(false);
  }, []);
  const closeQuickstart = useCallback(() => {
    setQuickstartVisible(false);
  }, []);
  // Persisting the preference is independent of dismissing; only closeQuickstart hides the dialog.
  const setQuickstartShowOnLoad = useCallback(
    (enabled) => {
      const next = Boolean(enabled);
      saveQuickstartSettings((current) => ({ ...(current ?? {}), showOnLoad: next }));
    },
    [saveQuickstartSettings],
  );
  return (
    <ControlSystemProvider>
      <RoomAudioPlayer />
      <KeyboardInputManager />
      <GamepadInputManager />
      <main className={`relative flex w-full flex-col ${themeGapClass} text-base`}>
        <LayoutProvider layout={layout}>
          <DriverHelpProvider openHelp={openHelp}>
            <DriverLayoutRoot />
          </DriverHelpProvider>
        </LayoutProvider>
      </main>
      <AlertFeed />
      <DuplicateIdentityOverlay />
      <RewardRunOverlay />
      <TurnAlertListener />
      <ModeGateOverlay />
      <SocketConnectionPill />

      <HelpOverlay
        visible={helpVisible}
        layout={layout}
        onClose={closeHelp}
        showOnLoad={helpSettings?.showOnLoad !== false}
        onToggleShowOnLoad={(enabled) => saveHelpSettings((current) => ({ ...(current ?? {}), showOnLoad: Boolean(enabled) }))}
      />
      <QuickstartOverlay
        visible={quickstartVisible}
        layout={layout}
        showOnLoad={quickstartSettings?.showOnLoad !== false}
        onToggleShowOnLoad={setQuickstartShowOnLoad}
        onClose={closeQuickstart}
      />
    </ControlSystemProvider>
  );
}

export default DriverPageRoot;
