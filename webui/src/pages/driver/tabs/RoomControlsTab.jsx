// Mobile Room Lights Tab
// Purpose: Owns the concrete mobile room-controls card order.
import { TabPanel } from '../../../ui/Tabs.jsx';
import HomeAssistantControls from '../../../features/activities/HomeAssistantControls.jsx';
import RoomCameraPanel from '../../../features/video/RoomCameraPanel.jsx';
import { themeStackClass } from '../../../ui/themes/index.js';
import { useLayout } from '../../../core/LayoutContext.jsx';

export default function RoomControlsTab() {
  const layout = useLayout();
  const panelId = layout === 'mobile-landscape' ? 'mobile-landscape-room' : 'mobile-portrait-room';
  return (
    <TabPanel id="roomcontrols">
      <div className={themeStackClass}>
        <HomeAssistantControls />
        <RoomCameraPanel panelId={panelId} />
      </div>
    </TabPanel>
  );
}
