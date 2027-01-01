// Settings Panel
// Purpose: Tabbed container for keybindings, controller, user options and admin tools.
import Tabs, { Tab, TabList, TabPanel, TabPanels } from '../../ui/Tabs.jsx';
import AdminTab from './AdminTab.jsx';
import GamepadMappingSettings from './GamepadMappingSettings/index.jsx';
import KeymapSettings from './KeymapSettings/index.jsx';
import UserOptionsTab from './UserOptionsTab.jsx';

export default function SettingsPanel() {
  // Settings owns grids outside its individual CardFrames. This boundary makes
  // those grids react to the panel's allocated width in any desktop column.
  return (
    <div className="@container">
      <Tabs defaultTab="keybindings">
      <TabList>
        {/* Four long labels cannot remain readable in one narrow sidebar row.
            Each tab claims half the row until this Settings container is wide,
            where the minimum is removed and the original single row returns. */}
        <Tab id="keybindings" className="min-w-[calc(50%-0.125rem)] @[28rem]:min-w-0">Keybindings</Tab>
        <Tab id="controller" className="min-w-[calc(50%-0.125rem)] @[28rem]:min-w-0">Controller</Tab>
        <Tab id="page" className="min-w-[calc(50%-0.125rem)] @[28rem]:min-w-0">User options</Tab>
        <Tab id="admin" className="min-w-[calc(50%-0.125rem)] @[28rem]:min-w-0">Admin</Tab>
      </TabList>
      <TabPanels>
        <TabPanel id="keybindings">
          <div className="space-y-0.5">
            <KeymapSettings />
          </div>
        </TabPanel>
        <TabPanel id="controller">
          <div className="space-y-0.5">
            <GamepadMappingSettings />
          </div>
        </TabPanel>
        <TabPanel id="page">
          <UserOptionsTab />
        </TabPanel>
        <TabPanel id="admin">
          <AdminTab />
        </TabPanel>
      </TabPanels>
      </Tabs>
    </div>
  );
}
