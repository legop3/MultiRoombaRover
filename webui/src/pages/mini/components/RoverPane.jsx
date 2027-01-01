// Rover Pane
// Purpose: Shows one rover on the mini page, as a snapshot tile in the fleet view or as full-size live video.
import RoverMediaPlayer from '../../../features/video/RoverMediaPlayer/index.jsx';
import RoverHelpOverlay from '../../../features/rovers/RoverHelpOverlay/index.jsx';
import BatteryBar from '../../../ui/BatteryBar/index.jsx';
import { displayDriverNameStyle, normalizeRoverColor } from '../../../features/rovers/roverColor.js';
import { getBatteryVisual } from '../utils.js';

// A standby pane loads invisibly behind the active one, so switching to it shows a picture at once.
export default function RoverPane({ ref, rover, frame, preview, tile, standby, liveVideo }) {
  const battery = tile ? getBatteryVisual({ rover, frame }) : null;
  return (
    <div ref={ref} aria-hidden={standby}
      className={tile ? 'relative flex min-h-0 min-w-0 flex-col overflow-hidden border-4 bg-black' :
        standby ? 'pointer-events-none absolute inset-0 opacity-0' : 'absolute inset-0'}
      style={tile ? { borderColor: normalizeRoverColor(rover.color) || '#262626' } : undefined}
    >
      <div className="relative flex h-full min-h-0 flex-1 items-center justify-center overflow-hidden">
        {tile ? (
          preview?.objectUrl ? (
            <img src={preview.objectUrl} alt={rover.name || rover.id} className="h-full w-full object-cover" />
          ) : (
            <span className="text-sm text-slate-300">{preview?.error ? 'Preview unavailable' : 'Waiting for frame…'}</span>
          )
        ) : (
          <RoverMediaPlayer
            roverId={rover.id}
            monitorViewing={!standby}
            forceMute={standby}
            pauseVideoWhenHidden={false}
            videoMode={liveVideo ? 'whep' : 'snapshot'}
            label={rover.name || rover.id}
            sensors={frame?.sensors || null}
          />
        )}
        <RoverHelpOverlay active={Boolean(rover.needsHelp)} />
      </div>
      {tile && (
        <div className="relative flex shrink-0 items-center justify-between gap-1 bg-black px-1 py-0.5 text-[clamp(16px,4.5vmin,36px)] font-bold leading-tight">
          {battery?.available && <BatteryBar visual={battery} />}
          <span className="relative z-10 truncate rounded-sm px-1" style={displayDriverNameStyle(rover.color)}>
            {rover.name || rover.id}
          </span>
          <span className="relative z-10 shrink-0 px-1 tabular-nums">
            {battery?.available ? `${battery.percentDisplay}%` : '-'}
          </span>
        </div>
      )}
    </div>
  );
}
