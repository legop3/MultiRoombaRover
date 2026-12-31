// Settings Provider
// Purpose: Supplies app-wide settings state and namespace-scoped update APIs. Scope: Bridges persistence helpers with React context for consistent settings access.
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { SETTINGS_DEFAULTS } from './namespaces.js';
import { loadSettings, saveSettings } from './persistence.js';

const SettingsContext = createContext(null);

export function SettingsProvider({ children }) {
  const [state, setState] = useState(() => ({ status: 'loading', data: {} }));

  useEffect(() => {
    const loaded = loadSettings();
    setState({ status: 'ready', data: loaded ?? {} });
  }, []);

  const saveAll = useCallback((nextData) => {
    const success = saveSettings(nextData ?? {});
    if (success) {
      setState({ status: 'ready', data: nextData ?? {} });
    } else {
      setState((prev) => ({ ...prev, status: 'error' }));
    }
    return success;
  }, []);

  const setNamespace = useCallback((namespace, updater) => {
    setState((prev) => {
      const baseData = prev.status === 'ready' ? prev.data : loadSettings() ?? {};
      const current = baseData[namespace] || {};
      const nextValue = typeof updater === 'function' ? updater(current) : { ...current, ...(updater ?? {}) };
      const nextData = { ...baseData, [namespace]: nextValue };
      const success = saveSettings(nextData);
      if (!success) {
        return { ...prev, status: 'error' };
      }
      return { status: 'ready', data: nextData };
    });
  }, []);

  const contextValue = useMemo(
    () => ({
      data: state.data,
      status: state.status,
      saveAll,
      setNamespace,
    }),
    [state, saveAll, setNamespace],
  );

  return <SettingsContext.Provider value={contextValue}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error('useSettings must be used within SettingsProvider');
  }
  return ctx;
}

export function useSettingsNamespace(namespace) {
  const { data, status, setNamespace } = useSettings();
  const stored = data[namespace];
  /*
    Memoized on the stored object so an unchanged setting keeps its identity.
    A fresh object per render would retrigger effects that synchronize settings
    to the server.
  */
  const value = useMemo(() => ({ ...SETTINGS_DEFAULTS[namespace], ...stored }), [namespace, stored]);

  // Updater functions receive only what the user has actually saved, so default
  // values are never written into storage as if they had been chosen.
  const save = useCallback(
    (update) => {
      setNamespace(namespace, (current) =>
        typeof update === 'function' ? update(current) : { ...current, ...(update ?? {}) },
      );
    },
    [namespace, setNamespace],
  );

  return { value, status, save };
}
