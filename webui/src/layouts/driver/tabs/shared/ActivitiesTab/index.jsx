import { useSessionSelector } from '../../../../../context/SessionContext.jsx';
// Driver Activities Tab
// Purpose: Owns the shared desktop/mobile ordering of activity cards.
import { TabPanel } from '../../../../../components/Tabs/index.jsx';
import HomeAssistantActivitiesPanel from '../../../../../components/HomeAssistantActivitiesPanel/index.jsx';
import NeatoCard from '../../../../../components/NeatoCard/index.jsx';
import LiftCard from '../../../../../components/LiftCard/index.jsx';
import BalanceBoardPanel from '../../../../../components/BalanceBoardPanel/index.jsx';
import BarcodeGamesPanel from '../../../../../components/BarcodeGamesPanel/index.jsx';
import ButtonBoxPanel from '../../../../../components/ButtonBoxPanel/index.jsx';
import KinectPanel from '../../../../../components/KinectPanel/index.jsx';
import { themeGapClass } from '../../../../../themes/index.js';
import { useLayout } from '../../../../LayoutContext.jsx';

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
        <KinectPanel />
      </div>
    </TabPanel>
  );
}
