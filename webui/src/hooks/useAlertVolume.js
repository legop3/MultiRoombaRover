// Alert Volume Hook
// Purpose: Combines the saved master and alert volumes into one playable 0-1 level.
import { useSettingsNamespace } from '../core/settings/index.js';
import { AUDIO_SETTINGS_DEFAULTS } from '../core/settings/namespaces.js';

export default function useAlertVolume() {
  const { value } = useSettingsNamespace('audio', AUDIO_SETTINGS_DEFAULTS);
  const masterVolume = Number.isFinite(value?.masterVolume) ? value.masterVolume : AUDIO_SETTINGS_DEFAULTS.masterVolume;
  const alertVolume = Number.isFinite(value?.alertVolume) ? value.alertVolume : AUDIO_SETTINGS_DEFAULTS.alertVolume;
  return Math.max(0, Math.min(1, masterVolume * alertVolume));
}
