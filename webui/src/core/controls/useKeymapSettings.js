// Keymap Settings Hook
// Purpose: Loads the saved key bindings into control state and saves changes to them.
import { useCallback, useEffect } from 'react';
import { useSettingsNamespace } from '../settings/index.js';
import { DEFAULT_KEYMAP } from './constants.js';
import { canonicalizeKeyInput } from './keymapUtils.js';

function cloneKeymap(map) {
  return Object.fromEntries(
    Object.entries(map || {}).map(([key, values]) => [key, Array.isArray(values) ? [...values] : []]),
  );
}

export default function useKeymapSettings(keymap, dispatch) {
  const { value: controlSettings, save: saveControlSettings } = useSettingsNamespace('controls');

  useEffect(() => {
    const mergedKeymap = { ...DEFAULT_KEYMAP, ...(controlSettings.keymap || {}) };
    dispatch({ type: 'control/set-keymap', payload: mergedKeymap });
  }, [controlSettings.keymap, dispatch]);

  const updateKeyBinding = useCallback(
    (bindingId, keyValue) => {
      if (!bindingId) return false;
      const canonical = canonicalizeKeyInput(keyValue);
      if (!canonical) return false;
      const next = cloneKeymap(keymap);
      next[bindingId] = [canonical];
      dispatch({ type: 'control/set-keymap', payload: next });
      saveControlSettings((current) => ({
        ...current,
        keymap: next,
      }));
      return true;
    },
    [dispatch, keymap, saveControlSettings],
  );

  const resetKeyBindings = useCallback(() => {
    const defaults = cloneKeymap(DEFAULT_KEYMAP);
    dispatch({ type: 'control/set-keymap', payload: defaults });
    saveControlSettings((current) => ({
      ...current,
      keymap: defaults,
    }));
  }, [dispatch, saveControlSettings]);

  return { updateKeyBinding, resetKeyBindings };
}
