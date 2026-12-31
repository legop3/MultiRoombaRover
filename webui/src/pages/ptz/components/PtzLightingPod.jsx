import { FaLightbulb, FaEye } from 'react-icons/fa';
import { useControlActions, useControlSelector } from '../../../core/controls/index.js';
import ControlHint from '../../../ui/ControlHint/index.jsx';
import PeripheralPod from '../../../features/hud/CornerPods/PeripheralPod.jsx';
import RoundControl from '../../../features/hud/CornerPods/RoundControl.jsx';

export default function PtzLightingPod({ open, onOpenChange }) {
  const { setHeadlight, setLaser } = useControlActions();
  const canControl = useControlSelector((control) => control.ptzControls.isActive);
  const { spotlightOn, irMode, pending } = useControlSelector((control) => control.ptzControls.lighting);
  return (
    <PeripheralPod open={open} onOpenChange={onOpenChange} label="camera lights" className="h-24 w-44">
      <RoundControl label="Spotlight" icon={FaLightbulb} keyLabel={<ControlHint actionId="headlightToggle" />} active={spotlightOn} disabled={!canControl || pending.spotlight} onClick={() => setHeadlight(!spotlightOn)} className="absolute left-5 top-1" />
      <RoundControl label={`Infrared: ${irMode}`} icon={FaEye} value={irMode} keyLabel={<ControlHint actionId="laserToggle" />} active={irMode === 'On'} disabled={!canControl || pending.ir} onClick={() => setLaser()} className="absolute right-1 bottom-1" />
    </PeripheralPod>
  );
}
