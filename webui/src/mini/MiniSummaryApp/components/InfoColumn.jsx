import BatteryBar from '../../../components/BatteryBar/index.jsx';
import RoverLabel from '../../../components/RoverLabel/index.jsx';
import AutoFitText from '../../../components/AutoFitText/index.jsx';
import { roverNameChromeStyle } from '../../../lib/roverColor.js';
import { getBatteryVisual } from '../utils.js';

export default function InfoColumn({
  rover,
  frame,
  driverLabel,
}) {
  const batteryVisual = getBatteryVisual({ rover, frame });
  const batteryPercent = batteryVisual?.available ? batteryVisual.percentDisplay : null;
  return (
    <div
      className="relative flex min-w-0 flex-1 flex-col overflow-hidden bg-black"
      style={roverNameChromeStyle(rover.color, 0.4)}
    >
      <div className="relative z-10 flex min-w-0 flex-1 flex-col justify-between text-center">
        <div className="min-w-0 bg-transparent px-0 py-0 leading-none">
          <RoverLabel
            rover={rover}
            fallback={rover.id}
            as={AutoFitText}
            className="leading-none"
            maxSize={1000}
            minSize={18}
          />
        </div>
        {driverLabel ? (
          <div className="min-w-0 bg-transparent px-0 py-0 leading-none">
            <AutoFitText className="font-semibold leading-none text-white" maxSize={1000} minSize={16}>
              {driverLabel}
            </AutoFitText>
          </div>
        ) : (
          <div />
        )}
        <div className="relative overflow-hidden bg-black">
          <BatteryBar visual={batteryVisual} variant="background" />
          <div className="relative z-10 px-1 py-1 text-center text-[clamp(28px,11vmin,80px)] font-bold leading-none text-white tabular-nums">
            {batteryPercent == null ? '—' : `${batteryPercent}%`}
          </div>
        </div>
      </div>
    </div>
  );
}
