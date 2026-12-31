// Mobile Landscape Driver Layout
// Purpose: Owns the concrete landscape video, controls, and secondary-card placement.
import AuxColumn from '../../../features/driving/MobileControls/AuxColumn.jsx';
import MovementColumn from '../../../features/driving/MobileControls/MovementColumn.jsx';
import DriverVideo from '../../../features/video/DriverVideo/index.jsx';
import { useSettingsNamespace } from '../../../core/settings/index.js';
import { themeGapClass } from '../../../ui/themes/index.js';
import MobileLayoutFrame from './MobileLayoutFrame/index.jsx';
import MobileSecondaryContent from './MobileSecondaryContent.jsx';

export default function MobileLandscapeLayout() {
  const { value: pageSettings } = useSettingsNamespace('page', { swapMobileControlColumns: false });
  const swap = Boolean(pageSettings?.swapMobileControlColumns);
  const columnClass = 'self-start h-[min(100svh,32rem)]';
  const firstColumn = swap
    ? <MovementColumn layout="landscape" className={columnClass} />
    : <AuxColumn layout="landscape" className={columnClass} />;
  const secondColumn = swap
    ? <AuxColumn layout="landscape" className={columnClass} />
    : <MovementColumn layout="landscape" className={columnClass} />;

  return (
    <MobileLayoutFrame>
      <div className={`flex flex-col ${themeGapClass}`}>
      {/* The center column deliberately contains only the driver video. */}
      <section className={`mobile-landscape-driver-grid grid ${themeGapClass}`}>
        {firstColumn}
        <div className="min-w-0 self-start">
          {/* The grid owns the 4:3 height constraint so its center track always
              matches the video. Any width the video cannot use is reassigned to
              the control columns instead of becoming empty gutters around it. */}
          <DriverVideo />
        </div>
        {secondColumn}
      </section>
        <MobileSecondaryContent />
      </div>
    </MobileLayoutFrame>
  );
}
