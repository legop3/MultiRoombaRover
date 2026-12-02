// Display Rover Cell
// Purpose: Shows one rover's room-readable driver and battery status.
// Scope: Reuses shared rover/battery presentation primitives while avoiding controls, queues, and video.
import { useVisualTelemetrySelector } from '../../../context/TelemetryContext.jsx';
import { batteryTelemetryEqual, selectBatteryTelemetry } from '../../../context/telemetryViews.js';
import AutoFitText from '../../../components/AutoFitText/index.jsx';
import BatteryBar from '../../../components/BatteryBar/index.jsx';
import { roverNameChromeStyle, roverSwatchStyle } from '../../../lib/roverColor.js';
import RoverLabel from '../../../components/RoverLabel/index.jsx';
import {
  formatBatteryText,
  formatCurrent,
  formatVoltage,
  getDisplayBatteryVisual,
} from '../utils.js';

function classNames(...values) {
  return values.filter(Boolean).join(' ');
}

function selectDocked(frame) {
  return frame?.roverState?.docked ?? null;
}

export default function DisplayRoverCell({ rover, driver }) {
  const docked = useVisualTelemetrySelector(rover.id, selectDocked);
  const batteryTelemetry = useVisualTelemetrySelector(rover?.id, selectBatteryTelemetry, batteryTelemetryEqual);
  const frame = { sensors: batteryTelemetry };
  const visual = getDisplayBatteryVisual({ rover, frame });
  const privateOpen = rover?.private?.enabled && rover.private.open;
  const privateRing = privateOpen && 'ring-4 ring-inset ring-amber-400';
  const batteryText = formatBatteryText(visual);
  const batteryVoltage = frame?.sensors.batteryVoltage;
  const batteryCurrent = frame?.sensors.batteryCurrent;
  const currentText = formatCurrent(batteryCurrent);
  const currentTone = Number(currentText) > 0 ? 'bg-emerald-800' : Number(currentText) < 0 ? 'bg-amber-800' : 'bg-slate-800';
  const active = Boolean(driver);
  const urgent = Boolean(visual?.urgentActive);
  const warn = Boolean(visual?.warnActive);
  const locked = Boolean(rover?.locked);

  return (
    <article style={roverNameChromeStyle(rover.color, 0.32)} className="relative isolate grid min-w-0 grid-cols-[fit-content(55%)_minmax(0,1fr)] items-center gap-x-2 bg-black px-2 py-1 text-center leading-tight [container-type:inline-size]">
      {docked != null && (
        <span
          role="img"
          aria-label={docked ? 'Docked' : 'Off dock'}
          title={docked ? 'Docked' : 'Off dock'}
          className="absolute inset-0 -z-10 flex justify-between"
        >
          {['left', 'right'].map(side => (
            <span
              key={side}
              className={classNames('w-[16px]', docked ? 'bg-slate-400' : 'border-2 border-slate-300')}
              style={docked ? roverSwatchStyle(rover.color) : undefined}
            />
          ))}
        </span>
      )}
      <div className="flex min-w-0 flex-col items-center text-[1.35em] font-black">
        <RoverLabel
          rover={rover}
          className={classNames('max-w-full truncate', privateRing)}
          title={privateOpen ? 'Private access open' : undefined}
        />
        {privateOpen && <span className="sr-only">Private access open</span>}
        <span className={classNames('max-w-full truncate', active ? 'text-white' : 'text-slate-400')}>{driver?.label || 'Idle'}</span>
      </div>
      {/* The names establish the row height. Measure the power stack inside
          that space so fitting its text cannot grow the row. */}
      <div className="relative min-w-0 self-stretch">
        <div className={classNames('absolute inset-0 rounded-sm', privateRing, privateOpen && 'p-1')}>
          <AutoFitText fitHeight minSize={1} className="flex w-max shrink-0 flex-col items-center font-bold tabular-nums">
            <span className={classNames('relative isolate overflow-hidden rounded-sm px-1', urgent || warn ? 'text-red-100' : 'text-white')}>
              <BatteryBar visual={visual} variant="background" />
              <span className="relative z-10">{batteryText}</span>
            </span>
            <span>{formatVoltage(batteryVoltage)} V</span>
            <span className={classNames('rounded-sm px-1 text-white', currentTone)}>{currentText} mA</span>
          </AutoFitText>
        </div>
      </div>
      {(rover?.needsHelp || locked) && (
        <div className="col-span-2 flex flex-wrap justify-center gap-x-2 font-black [overflow-wrap:anywhere]">
          {rover.needsHelp && <span className="bg-red-600 px-1 text-white">Needs help</span>}
          {locked && <span className="bg-red-700 px-1 text-white">{['Locked', rover.lockReason].filter(Boolean).join(' · ')}</span>}
        </div>
      )}
    </article>
  );
}
