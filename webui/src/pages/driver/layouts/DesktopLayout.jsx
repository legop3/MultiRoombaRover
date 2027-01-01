// Desktop Driver Layout
// Purpose: Places existing site columns around the full-height rover video and integrated HUD.
// Scope: Owns the default desktop composition only; video and HUD behavior remain component concerns.
import DriverVideo from '../../../features/video/DriverVideo/index.jsx';
import ChatPanel from '../../../features/chat/ChatPanel/index.jsx';
import RawUserPilePanel from '../../../features/community/RawUserPilePanel.jsx';
import RoverQueuesPanel from '../../../features/rovers/RoverQueuesPanel.jsx';
import ReplaySourcesPanel from '../../../features/replay/ReplaySourcesPanel/index.jsx';
import HomeAssistantControls from '../../../features/activities/HomeAssistantControls.jsx';
import RoomCameraPanel from '../../../features/video/RoomCameraPanel.jsx';
import GlobalObjectiveBanner from '../../../features/alerts/GlobalObjectiveBanner.jsx';
import DriverAdCard from '../../../features/community/DriverAdCard.jsx';
import OverseerPreferencePanel from '../../../features/settings/OverseerPreferencePanel.jsx';
import PtzQueueCard from '../../../features/ptz/PtzCamera.jsx';
import LinkButtonsPanel from '../../../features/community/LinkButtonsPanel.jsx';
import Tabs, { Tab, TabList, TabPanel, TabPanels } from '../../../ui/Tabs.jsx';
import ActivitiesTab from '../tabs/ActivitiesTab.jsx';
import AccessTab from '../tabs/AccessTab.jsx';
import AccessTabButton from '../tabs/AccessTabButton.jsx';
import HelpTab from '../tabs/HelpTab.jsx';
import SettingsTab from '../tabs/SettingsTab.jsx';
import { themeGapClass } from '../../../ui/themes/index.js';
import { useVideoFullscreen } from '../../../ui/fullscreen/useVideoFullscreen.js';

// In fullscreen each sidebar waits offscreen except for an invisible 2px strip. Bumping the
// screen edge hovers that strip, which brings the sidebar in until the cursor leaves it.
// The clip keeps the strip clear of the corner pods and their popout buttons until it opens.
// z-130 is above the fullscreen video (z-120) and below popups and alerts (z-200 and up).
const FULLSCREEN_SIDEBAR_CLASS = 'fixed inset-y-0 z-130 w-112 bg-neutral-950 opacity-0 [clip-path:inset(11rem_0)] hover:translate-x-0 hover:opacity-100 hover:[clip-path:none]';

function LeftColumnTabs() {
  return (
    <Tabs defaultTab="room">
      <TabList className="sticky top-0 z-30 shrink-0 bg-neutral-950">
        <Tab id="room">Room</Tab>
        <Tab id="activities">Activities</Tab>
        <AccessTabButton />
      </TabList>
      <TabPanels>
        <TabPanel id="room">
          <div className="flex flex-col gap-y-2">
            {/* The objective belongs below the selector so the tab bar remains the first visible,
                sticky control at the top of the independently scrolling left column. */}
            <GlobalObjectiveBanner layout="desktop" />
            <HomeAssistantControls />
            <RoomCameraPanel defaultOrientation="vertical" panelId="newdrive-left-sidebar" />
          </div>
        </TabPanel>
        {/* These shared tabs retain their existing feature gates and mounted-media behavior. */}
        <ActivitiesTab />
        <AccessTab />
      </TabPanels>
    </Tabs>
  );
}

function CommunityColumn() {
  return (
    <div className="flex flex-col gap-y-2">
      {/* The chat card sizes itself (`defaultHeight`, persisted resize); no fixed-height
          wrapper reserves a slot, so cards below reflow as it grows/shrinks. `minHeight`
          keeps the composer usable in a narrow column; the sidebar scrolls so every
          rover/site panel below remains reachable on a 720p display. */}
      <ChatPanel fillHeight defaultHeight={384} resizable />
      <ReplaySourcesPanel panelId="newdrive-replay-sources" />
      <RoverQueuesPanel title="Rovers" />
      <LinkButtonsPanel fillHeight={false} />
      <PtzQueueCard layout="desktop" />
      <RawUserPilePanel compact hideNicknameForm />
      <OverseerPreferencePanel />
    </div>
  );
}

function RightColumnTabs() {
  return (
    <Tabs defaultTab="community">
      <TabList className="sticky top-0 z-30 shrink-0 bg-neutral-950">
        <Tab id="community">Chat/Rovers</Tab>
        <Tab id="help">Help</Tab>
        <Tab id="settings">Settings</Tab>
      </TabList>
      <TabPanels>
        <TabPanel id="community">
          <CommunityColumn />
        </TabPanel>
        <HelpTab />
        <SettingsTab />
      </TabPanels>
    </Tabs>
  );
}

export default function DesktopLayout() {
  const { active: fullscreen } = useVideoFullscreen();

  return (
    /* Equal 17rem minimums keep reused site cards usable on a 1280px desktop.
       The center track deliberately retains a zero minimum so the 4:3 video,
       rather than either sidebar, gives up width when the viewport is tight. */
    <div
      className={`grid h-screen min-w-0 w-full grid-cols-[minmax(17rem,1fr)_minmax(0,133.333vh)_minmax(17rem,1fr)] overflow-hidden ${themeGapClass}`}
    >
      <aside
        className={`flex min-h-0 min-w-0 flex-col gap-y-2 overflow-x-hidden overflow-y-auto ${fullscreen ? `${FULLSCREEN_SIDEBAR_CLASS} left-0 -translate-x-[calc(100%-2px)]` : ''}`}
        aria-label="Room, activities, and site information"
      >
        <LeftColumnTabs />
        <DriverAdCard className="mt-auto" />
      </aside>

      <DriverVideo />

      <aside
        className={`flex min-h-0 min-w-0 flex-col gap-y-2 overflow-x-hidden overflow-y-auto ${fullscreen ? `${FULLSCREEN_SIDEBAR_CLASS} right-0 translate-x-[calc(100%-2px)]` : ''}`}
        aria-label="Chat, rovers, help, and settings"
      >
        <RightColumnTabs />
      </aside>
    </div>
  );
}
