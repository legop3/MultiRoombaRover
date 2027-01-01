// Session Context Provider
// Purpose: Gives the UI tree the synchronized session state and the actions that change it.
/* eslint-disable react-refresh/only-export-components */

import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { createSelectorStore, useStoreSelector } from '../selectorStore.js';
import { useSocket } from '../socket/SocketContext.jsx';
import { createSessionActions } from './sessionActions.js';
import { attachSessionFeeds } from './sessionFeeds.js';
import { attachSessionSync } from './sessionSync.js';

const INITIAL_STATE = {
  connected: false,
  session: null,
  logs: [],
  adminLogs: [],
  overseerControlState: null,
  overseerMemory: null,
  alerts: [],
  latestReplay: null,
  duplicateIdentityBlock: null,
  roverRemovalNotice: null,
};

const SessionContext = createContext(null);

export function SessionProvider({ children }) {
  const socket = useSocket();
  const [store] = useState(() => createSelectorStore({ ...INITIAL_STATE, connected: socket.connected }));

  useEffect(() => {
    const detachFeeds = attachSessionFeeds(socket, store);
    const detachSync = attachSessionSync(socket, store);
    return () => {
      detachFeeds();
      detachSync();
    };
  }, [socket, store]);

  const value = useMemo(
    () => ({ store, actions: createSessionActions(socket, store) }),
    [socket, store],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

function useSessionContext() {
  const context = useContext(SessionContext);
  if (!context) {
    throw new Error('Session hooks must be used within SessionProvider');
  }
  return context;
}

export function useSessionSelector(selector, equalityFn) {
  return useStoreSelector(useSessionContext().store, selector, equalityFn);
}

export function useSessionActions() {
  return useSessionContext().actions;
}

export function useSession() {
  const state = useSessionSelector((value) => value);
  const actions = useSessionActions();
  return useMemo(() => ({ ...state, ...actions }), [actions, state]);
}
