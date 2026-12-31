import { useSessionSelector } from '../../../core/session/SessionContext.jsx';
// Driver Activities Tab
// Purpose: Owns the shared desktop/mobile ordering of activity cards.
import { TabPanel } from '../../../ui/Tabs.jsx';
import HomeAssistantActivitiesPanel from '../../../features/activities/HomeAssistantActivitiesPanel/index.jsx';
import NeatoCard from '../../../features/activities/NeatoCard.jsx';
import LiftCard from '../../../features/activities/LiftCard.jsx';
import BalanceBoardPanel from '../../../features/activities/BalanceBoardPanel.jsx';
import BarcodeGamesPanel from '../../../features/activities/BarcodeGamesPanel.jsx';
import ButtonBoxPanel from '../../../features/activities/ButtonBoxPanel.jsx';
import { themeGapClass } from '../../../ui/themes/index.js';
import { useLayout } from '../../../core/LayoutContext.jsx';

export default function ActivitiesTab() {
  const permissions = useSessionSelector(state => state.session?.permissions);
  const layout = useLayout();
  return (
    <TabPanel id="activities">
      <div className={`flex flex-col ${layout === 'desktop' ? 'gap-y-2' : themeGapClass}`}>
        {permissions?.['neato.operate'] && <NeatoCard />}
        {permissions?.['lift.operate'] && <LiftCard />}
        {permissions?.['activities.control'] && <HomeAssistantActivitiesPanel />}
        <BalanceBoardPanel />
        <BarcodeGamesPanel />
        <ButtonBoxPanel />
      </div>
    </TabPanel>
  );
}
