// New Drive Video
// Purpose: Composes media and rover HUD overlays in one stage.
// Scope: Owns the current driver video surface; page columns remain layout concerns.
import RoverMediaPlayer from '../RoverMediaPlayer/index.jsx';
import MicConnectionNotice from '../../hud/MicConnectionNotice.jsx';
import OvercurrentOverlay from '../../hud/OvercurrentOverlay/index.jsx';
import RoverDescriptionOverlay from '../../hud/RoverDescriptionOverlay.jsx';
import CornerPods from '../../hud/CornerPods/index.jsx';
import DockingHud from '../../hud/DockingHud.jsx';
import WheelDropIndicators from '../../hud/WheelDropIndicators/index.jsx';
import BottomSensorHud from '../../hud/BottomSensorHud/index.jsx';
import { useSessionSelector } from '../../../core/session/SessionContext.jsx';
import { useControlSelector } from '../../../core/controls/index.js';
import { useDriverVideoModePolicy } from './useDriverVideoModePolicy.js';
import { useLayout } from '../../../core/LayoutContext.jsx';
import { useVideoFullscreen } from '../../../ui/fullscreen/useVideoFullscreen.js';
import EmptyDriverVideoNotice from './EmptyDriverVideoNotice.jsx';

// Mobile keeps the same HUD composition and coordinate system as desktop, but its
// physically smaller video stage needs the complete interface reduced as one unit.
// Keeping this as one scale value prevents individual pods and sensor layers from
// drifting apart as their responsive behavior evolves.
const MOBILE_HUD_SCALE = 0.68;

export default function DriverVideo() {
  const layout = useLayout();
  const mobileHud = layout !== 'desktop';
  const fullscreen = useVideoFullscreen();
  // Mobile fullscreens its whole control layout, so the video must not cover it there.
  const fillScreen = !mobileHud && fullscreen.active;
  // Cover the page columns while staying below popups and alerts, which start at z-200.
  const desktopFrameClass = fillScreen ? 'fixed inset-0 z-120 bg-black' : 'h-screen';
  const roverId = useSessionSelector((state) => state.session?.assignment?.roverId ?? null);
  const videoMode = useDriverVideoModePolicy(roverId);
  const lastControlIntentAt = useControlSelector((control) => control.state.lastControlIntentAt);

  if (!roverId) {
    return (
      <div
        className={`min-h-0 w-full overflow-hidden bg-black ${mobileHud ? 'aspect-4/3 shrink-0' : desktopFrameClass}`}
        aria-label="No rover assigned"
      >
        {/* Keep the unassigned state inside the same solid video-shaped stage
            so removing a rover does not expose the page background or leave a
            visually empty hole where the live picture had been. */}
        <EmptyDriverVideoNotice />
      </div>
    );
  }

  return (
    <section
      className={`flex min-h-0 w-full items-center overflow-hidden ${mobileHud ? 'shrink-0' : desktopFrameClass}`}
      aria-label="Rover video and HUD"
    >
      {/* Media and overlays share one containing block. In the page it is 4:3, so narrow columns
          shrink its height too and the HUD stays on the picture. Fullscreen uses the whole
          screen so 16:9 rovers fill it; object-contain still keeps every picture's own shape. */}
      <div className={`relative w-full ${fillScreen ? 'h-full' : 'aspect-4/3'} overflow-hidden bg-black [&_img]:object-contain [&_video]:object-contain`}>
        <RoverMediaPlayer roverId={roverId} videoMode={videoMode} />

        <div
          className="pointer-events-none absolute left-0 top-0 z-30 h-full w-full origin-top-left"
          style={mobileHud ? {
            /* The inverse logical dimensions exactly cancel the visual scale. An item
               anchored at right: 0 or bottom: 0 therefore still lands on the real video
               edge instead of floating inward after the layer is reduced. */
            width: `${100 / MOBILE_HUD_SCALE}%`,
            height: `${100 / MOBILE_HUD_SCALE}%`,
            transform: `scale(${MOBILE_HUD_SCALE})`,
          } : undefined}
        >
          {/* Mobile already owns its physical rover controls outside the video. Keep the
              informational HUD and chat, but do not duplicate those controls in corner pods. */}
          <CornerPods roverId={roverId} />
          <DockingHud roverId={roverId} />
          <WheelDropIndicators roverId={roverId} />
          <BottomSensorHud roverId={roverId} />

          {/* Overcurrent remains a stage-wide safety condition. Battery warnings are intentionally
              owned by the top-right battery pod so they stay connected to their source and can
              account for whether the rover is driving, docking, or already charging. */}
          <MicConnectionNotice />
          <OvercurrentOverlay roverId={roverId} compact={mobileHud} />
          <RoverDescriptionOverlay mobileHud={mobileHud} controlIntentAt={lastControlIntentAt} />
        </div>
      </div>
    </section>
  );
}
