// Driver Help Tab
// Purpose: Owns the shared driver help panel placement.
import { TabPanel } from '../../../ui/Tabs.jsx';
import HelpPanel from '../../../features/help/HelpPanel.jsx';
import { useOpenDriverHelp } from '../DriverHelpContext.jsx';
import { useLayout } from '../../../core/LayoutContext.jsx';

export default function HelpTab() {
  const openHelp = useOpenDriverHelp();
  const layout = useLayout();
  return (
    <TabPanel id="help">
      <HelpPanel layout={layout} onOpenOverlay={openHelp} />
    </TabPanel>
  );
}
