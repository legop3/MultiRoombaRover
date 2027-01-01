// Driver Layout Root
// Purpose: Selects and frames the concrete desktop or mobile driver composition.
// Scope: Owns layout-only mobile framing so App.jsx does not place page cards.
import DesktopLayout from './DesktopLayout.jsx';
import MobilePortraitLayout from './MobilePortraitLayout.jsx';
import MobileLandscapeLayout from './MobileLandscapeLayout.jsx';
import { useLayout } from '../../../core/LayoutContext.jsx';

export default function DriverLayoutRoot() {
  const layout = useLayout();

  if (layout === 'desktop') return <DesktopLayout />;
  return layout === 'mobile-landscape' ? <MobileLandscapeLayout /> : <MobilePortraitLayout />;
}
