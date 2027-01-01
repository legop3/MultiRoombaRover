// Rover Audio Gain Hook
// Purpose: Works out how loud rover audio should be, lowering it while the main brush is running.
import { useTelemetrySelector } from '../../../core/telemetry/TelemetryContext.jsx';
import {
  mainBrushAudioTelemetryEqual,
  selectMainBrushAudioTelemetry,
} from '../../../core/telemetry/telemetryViews.js';
import useAudioSettings from '../../../hooks/useAudioSettings.js';
import { BRUSH_CURRENT_THRESHOLD_MA } from './constants.js';

export default function useRoverAudioGain(roverId, sensors) {
  const { masterVolume, roverVolume, mainBrushDuckEnabled, mainBrushDuckAmount } = useAudioSettings();
  const telemetry = useTelemetrySelector(roverId, selectMainBrushAudioTelemetry, mainBrushAudioTelemetryEqual);
  const mainBrushCurrentMa = sensors ? sensors.mainBrushCurrentMa : telemetry?.mainBrushCurrentMa;
  const mainBrushOvercurrent = sensors ? sensors.wheelOvercurrents?.mainBrush : telemetry?.mainBrushOvercurrent;
  const mainBrushActive = Boolean(
    (Number(mainBrushCurrentMa) || 0) > BRUSH_CURRENT_THRESHOLD_MA || mainBrushOvercurrent,
  );
  const baseRoverGain = masterVolume * roverVolume;
  const effectiveRoverGain =
    mainBrushDuckEnabled && mainBrushActive ? baseRoverGain * (1 - mainBrushDuckAmount) : baseRoverGain;

  return { baseRoverGain, effectiveRoverGain, mainBrushActive, mainBrushDuckAmount, mainBrushDuckEnabled };
}
