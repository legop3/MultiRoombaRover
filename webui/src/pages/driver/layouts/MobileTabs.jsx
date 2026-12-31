// Mobile Driver Tabs
// Purpose: Owns the shared mobile tab selector, state, and per-tab modules.
import { useCallback, useState } from 'react';
import Tabs, { Tab, TabList, TabPanels } from '../../../ui/Tabs.jsx';
import MobileChatTab from '../tabs/ChatTab.jsx';
import RoomControlsTab from '../tabs/RoomControlsTab.jsx';
import ActivitiesTab from '../tabs/ActivitiesTab.jsx';
import AccessTab from '../tabs/AccessTab.jsx';
import AccessTabButton from '../tabs/AccessTabButton.jsx';
import HelpTab from '../tabs/HelpTab.jsx';
import SettingsTab from '../tabs/SettingsTab.jsx';

export default function MobileTabs() {
  const [activeTab, setActiveTab] = useState('chat');
  const handleTabChange = useCallback((tab) => setActiveTab(tab), []);

  return (
    <section className="mobile-tabs-snap text-base">
      <Tabs defaultTab="chat" currentTab={activeTab} onTabChange={handleTabChange}>
        <TabList>
          <Tab id="chat">Chat</Tab>
          <Tab id="activities">Activities</Tab>
          <AccessTabButton />
          <Tab id="roomcontrols">Room Lights</Tab>
          <Tab id="help">Help</Tab>
          <Tab id="settings">Settings</Tab>
        </TabList>
        <TabPanels>
          <MobileChatTab />
          <ActivitiesTab />
          <AccessTab />
          <RoomControlsTab />
          <HelpTab />
          <SettingsTab />
        </TabPanels>
      </Tabs>
    </section>
  );
}
