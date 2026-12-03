import { useState } from 'react';
import { FaBolt, FaHome, FaGamepad } from 'react-icons/fa';
import SpectatorQueueHud from '../HudOverlays/SpectatorQueueHud.jsx';
import RoverMediaPlayer from '../RoverMediaPlayer/index.jsx';
import { TurnPod } from '../HudOverlays/newgen/CornerPods/TopLeftPod.jsx';
import TopRightPod from '../HudOverlays/newgen/CornerPods/TopRightPod.jsx';
import WheelDropIndicators from '../HudOverlays/newgen/WheelDropIndicators/index.jsx';
import BottomSensorHud from '../HudOverlays/newgen/BottomSensorHud/index.jsx';
import ExpansionToggle from '../HudOverlays/newgen/CornerPods/ExpansionToggle.jsx';
import OvercurrentOverlay from '../HudOverlays/OvercurrentOverlay/index.jsx';
import RoverHelpOverlay from '../RoverHelpOverlay/index.jsx';
import { useSessionSelector } from '../../context/SessionContext.jsx';
import { useVisualTelemetrySelector } from '../../context/TelemetryContext.jsx';
import { selectDockTelemetry, dockTelemetryEqual } from '../../context/telemetryViews.js';
import { normalizeRoverColor } from '../../lib/roverColor.js';

function DockStatusPod({ rover }) {
  const dock = useVisualTelemetrySelector(rover.id, selectDockTelemetry, dockTelemetryEqual);
  const [open, setOpen] = useState(true);
  const contact = dock?.homeBase;
  const status = contact === true ? 'Docked' : dock?.autoDocking ? 'Seeking dock' : contact === false ? 'Off dock' : 'Dock unknown';
  const charging = dock?.chargingStateLabel;
  const driveTone = dock?.drivingMode === true ? 'text-emerald-200'
    : dock?.drivingMode === false ? 'text-amber-200' : 'text-slate-200';
  const dockTone = contact === true ? 'text-emerald-200' : dock?.autoDocking ? 'text-sky-200' : 'text-slate-200';
  const chargeTone = charging === 'Charging' ? 'text-emerald-200'
    : charging === 'Not charging' && contact === true ? 'text-amber-200' : 'text-slate-200';
  return (
    <div className="pointer-events-auto absolute left-0 top-1/2 z-30 flex -translate-y-1/2 flex-col items-start">
      {open && (
        <div className="space-y-0.5 bg-black/60 px-1 py-0.5 text-xs font-bold leading-tight [text-shadow:0_1px_2px_black]">
          <div className={`flex items-center gap-1 ${dockTone}`}><FaHome aria-hidden="true" />{status}</div>
          <div className={`flex items-center gap-1 ${chargeTone}`}><FaBolt aria-hidden="true" />{charging && charging !== 'Unknown' ? charging : 'Charge unknown'}</div>
          <div className={`flex items-center gap-1 ${driveTone}`}><FaGamepad aria-hidden="true" />{dock?.drivingMode == null ? 'Mode unknown' : dock.oiModeLabel}</div>
        </div>
      )}
      <ExpansionToggle direction={open ? 'left' : 'right'} label={open ? 'Hide dock status' : 'Show dock status'} onClick={() => setOpen(!open)} />
    </div>
  );
}

export default function SpectateVideo({ rover }) {
  const snapshotOnly = useSessionSelector((state) =>
    state.session?.role === 'spectator' && state.session?.isLocalNetwork === false &&
    state.session?.bandwidthSavings?.externalSpectatorVideo === 'snapshots',
  );
  const driver = rover.turn?.queue?.find(entry => entry.socketId === rover.turn.currentId);
  return (
    <article className="relative isolate aspect-4/3 w-full min-w-0 self-start overflow-hidden rounded-sm border-2 bg-black"
      style={{ borderColor: normalizeRoverColor(rover.color) || '#404040' }}>
      <div className="absolute inset-0">
        <RoverMediaPlayer roverId={rover.id} label={rover.name} videoMode={snapshotOnly ? 'snapshot' : null} />
      </div>
      <div className="pointer-events-none absolute inset-0 z-30">
        {rover.turn && <TurnPod turns={rover.turn} spectator>
          <span className="max-w-28 truncate text-sm text-white" title={rover.description}>{driver?.name || 'Idle'}</span>
        </TurnPod>}
        <TopRightPod roverId={rover.id} spectator />
        <WheelDropIndicators roverId={rover.id} />
        <BottomSensorHud roverId={rover.id} />
        <SpectatorQueueHud turn={rover.turn} className="pointer-events-auto absolute bottom-0 left-0 z-30 max-h-[28%] max-w-[35%] overflow-y-auto" />
        <DockStatusPod rover={rover} />
        <OvercurrentOverlay roverId={rover.id} />
        {rover.description && <p className="absolute inset-x-1/4 top-12 line-clamp-2 text-center text-sm text-white [text-shadow:0_1px_3px_black]">{rover.description}</p>}
        <RoverHelpOverlay active={Boolean(rover.needsHelp)} />
      </div>
    </article>
  );
}
