// Alert Volume Hook
// Purpose: Combines the saved master and alert volumes into one playable 0-1 level.
import useAudioSettings from './useAudioSettings.js';

export default function useAlertVolume() {
  const { masterVolume, alertVolume } = useAudioSettings();
  return masterVolume * alertVolume;
}
