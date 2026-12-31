// Driver Settings Tab
// Purpose: Owns the shared driver settings panel placement.
import { TabPanel } from '../../../ui/Tabs.jsx';
import SettingsPanel from '../../../features/settings/SettingsPanel.jsx';
import { themeStackClass } from '../../../ui/themes/index.js';
import { useLayout } from '../../../core/LayoutContext.jsx';

export default function SettingsTab() {
  const layout = useLayout();
  const wrapped = layout !== 'desktop';
  return (
    <TabPanel id="settings">
      {wrapped ? <div className={themeStackClass}><SettingsPanel /></div> : <SettingsPanel />}
    </TabPanel>
  );
}
