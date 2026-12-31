// Horn Settings Hook
// Purpose: Reads and edits the saved horn sound for every surface that shows horn controls.
import { useCallback, useMemo } from 'react';
import { useSettingsNamespace } from './index.js';
import { HORN_SETTINGS_DEFAULTS } from './namespaces.js';
import { HORN_MAX_FREQUENCY } from '../controls/constants.js';

const FREQUENCY_COUNT = 4;

function clampFrequency(value) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return 0;
  return Math.min(HORN_MAX_FREQUENCY, Math.round(number));
}

function normalizeFrequencies(value) {
  const base = Array.isArray(value) ? value : HORN_SETTINGS_DEFAULTS.freqs;
  return Array.from({ length: FREQUENCY_COUNT }, (_, index) => clampFrequency(base[index]));
}

export default function useHornSettings() {
  const { value, save } = useSettingsNamespace('horn');
  const frequencies = useMemo(() => normalizeFrequencies(value?.freqs), [value?.freqs]);

  const setWaveform = useCallback(
    (next) => save((current) => ({ ...(current ?? {}), waveform: next === 'sine' ? 'sine' : 'saw' })),
    [save],
  );

  const setFrequency = useCallback((index, next) => {
    save((current) => {
      // Build from the saved values on every edit so rapid changes cannot
      // overwrite a neighbouring frequency with a stale render-time copy.
      const freqs = normalizeFrequencies(current?.freqs);
      freqs[index] = clampFrequency(next);
      return { ...(current ?? {}), freqs };
    });
  }, [save]);

  return {
    waveform: value?.waveform === 'sine' ? 'sine' : 'saw',
    frequencies,
    setWaveform,
    setFrequency,
  };
}
