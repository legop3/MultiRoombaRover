// Mobile Driver Secondary Content
// Purpose: Owns the identical replay, queue, tabs, and terminal-ad composition used by both mobile layouts.
import DriverAdCard from '../../../features/community/DriverAdCard.jsx';
import PtzQueueCard from '../../../features/ptz/PtzCamera.jsx';
import ReplaySourcesPanel from '../../../features/replay/ReplaySourcesPanel/index.jsx';
import RoverQueuesPanel from '../../../features/rovers/RoverQueuesPanel.jsx';
import { themeGapClass } from '../../../ui/themes/index.js';
import { useLayout } from '../../../core/LayoutContext.jsx';
import MobileTabs from './MobileTabs.jsx';

export default function MobileSecondaryContent() {
  const layout = useLayout();
  const portrait = layout === 'mobile-portrait';
  const replayPanelId = portrait
    ? 'replay-sources-mobile-portrait'
    : 'replay-sources-mobile-landscape';

  return (
    <div className={`mobile-content-snap flex flex-col ${themeGapClass} ${portrait ? '' : 'pb-0'}`}>
      <div className={`grid ${themeGapClass} grid-cols-2`}>
        <div className="space-y-0.5">
          <ReplaySourcesPanel panelId={replayPanelId} />
          <PtzQueueCard layout={layout} />
        </div>
        <RoverQueuesPanel />
      </div>
      <MobileTabs />
      <DriverAdCard />
    </div>
  );
}
