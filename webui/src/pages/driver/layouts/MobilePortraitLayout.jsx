// Mobile Portrait Driver Layout
// Purpose: Owns the concrete portrait video, controls, and secondary-card placement.
import AuxColumn from '../../../features/driving/MobileControls/AuxColumn.jsx';
import MovementColumn from '../../../features/driving/MobileControls/MovementColumn.jsx';
import DriverVideo from '../../../features/video/DriverVideo/index.jsx';
import { useSettingsNamespace } from '../../../core/settings/index.js';
import { themeGapClass } from '../../../ui/themes/index.js';
import MobileLayoutFrame from './MobileLayoutFrame/index.jsx';
import MobileSecondaryContent from './MobileSecondaryContent.jsx';

export default function MobilePortraitLayout() {
  const { value: pageSettings } = useSettingsNamespace('page', { swapMobileControlColumns: false });
  const swap = Boolean(pageSettings?.swapMobileControlColumns);
  const columnHeight = 'h-[min(60svh,24rem)]';
  const firstColumn = swap
    ? <MovementColumn layout="portrait" className={columnHeight} />
    : <AuxColumn layout="portrait" className={columnHeight} />;
  const secondColumn = swap
    ? <AuxColumn layout="portrait" className={columnHeight} />
    : <MovementColumn layout="portrait" className={columnHeight} />;

  return (
    <MobileLayoutFrame>
      <div className={`flex flex-col ${themeGapClass}`}>
      {/* DriverVideo reads the shared layout context and removes only its redundant
          physical-control pods; the established portrait controls below remain unchanged. */}
      <DriverVideo />
      {/* Preserve the existing two-column portrait control surface exactly. */}
      <section className="mobile-touch-control text-white">
        <div className="mobile-touch-control grid grid-cols-2 gap-0.5 items-stretch">
          {firstColumn}
          {secondColumn}
        </div>
      </section>
        <MobileSecondaryContent />
      </div>
    </MobileLayoutFrame>
  );
}
