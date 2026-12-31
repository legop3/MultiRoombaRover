// Rover Lights Hook
// Purpose: Switches the headlight and laser, or the PTZ camera's spotlight and infrared while that is being driven.
import { useCallback } from 'react';

export default function useRoverLights({ pipeline, ptzControls, recordControlIntent, roomLightsLockedOn }) {
  const setHeadlight = useCallback(
    (headlightOn) => {
      if (ptzControls.setSpotlight(headlightOn)) {
        recordControlIntent();
        return;
      }
      if (!pipeline.headlight) return;
      // Web controls now speak in logical device state. Any electrical
      // inversion needed by the actual GPIO driver is handled by roverd's
      // activeLow config, so this command stays readable and direct.
      const action = typeof headlightOn === 'boolean' ? (headlightOn ? 'on' : 'off') : 'toggle';
      pipeline.sendHeadlight(action);
      recordControlIntent();
    },
    [pipeline, ptzControls, recordControlIntent],
  );

  const toggleHeadlight = useCallback(() => {
    setHeadlight();
  }, [setHeadlight]);

  const setLaser = useCallback(
    (laserOn) => {
      if (ptzControls.setIr(laserOn)) {
        recordControlIntent();
        return;
      }
      if (!pipeline.laser) return;
      if (roomLightsLockedOn && laserOn !== false) return;
      // The laser shares the same logical toggle contract as the headlight; it
      // is separate only because it has its own GPIO pin, UI control, and keybind.
      const action = typeof laserOn === 'boolean' ? (laserOn ? 'on' : 'off') : 'toggle';
      pipeline.sendLaser(action);
      recordControlIntent();
    },
    [pipeline, ptzControls, recordControlIntent, roomLightsLockedOn],
  );

  const toggleLaser = useCallback(() => {
    setLaser();
  }, [setLaser]);

  return { setHeadlight, toggleHeadlight, setLaser, toggleLaser };
}
