// Audio Settings Hook
// Purpose: Reads the saved audio levels as numbers that are safe to hand to a media element.
import { useSettingsNamespace } from '../core/settings/index.js';
import { AUDIO_SETTINGS_DEFAULTS } from '../core/settings/namespaces.js';

export function clampLevel(value) {
  return Math.max(0, Math.min(1, value));
}

export default function useAudioSettings() {
  const { value, save } = useSettingsNamespace('audio');
  const level = (key) => clampLevel(Number.isFinite(value[key]) ? value[key] : AUDIO_SETTINGS_DEFAULTS[key]);

  return {
    masterVolume: level('masterVolume'),
    alertVolume: level('alertVolume'),
    roverVolume: level('roverVolume'),
    roomVolume: level('roomVolume'),
    mainBrushDuckEnabled: Boolean(value.mainBrushDuckEnabled),
    mainBrushDuckAmount: level('mainBrushDuckAmount'),
    save,
  };
}
