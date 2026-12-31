// Telemetry Context Provider
// Purpose: Feeds rover telemetry events from the socket into the telemetry store and gives components hooks to read it.
/* eslint-disable react-refresh/only-export-components */

import { createContext, useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { useSocket } from '../socket/SocketContext.jsx';
import { useSessionSelector } from '../session/SessionContext.jsx';
import { createTelemetryStore } from './telemetryStore.js';

const EMPTY_FRAMES = Object.freeze({});

const TelemetryContext = createContext(null);

function selectFrameIdentity(frame) {
  return frame;
}

export function TelemetryProvider({ children }) {
  const socket = useSocket();
  const spectator = useSessionSelector((state) => state.session?.role === 'spectator');
  const [store] = useState(createTelemetryStore);

  useEffect(() => {
    store.setVisualPolicy({ spectator });
  }, [spectator, store]);

  useEffect(() => {
    function handleSensorFrame({ roverId, sensors = {}, frame = {}, overcurrentProtection = null }) {
      store.updateFrame(roverId, {
        sensors,
        // Protection is server-calculated policy state, not a native Roomba
        // sensor. Keeping it beside `sensors` preserves that distinction while
        // allowing selectors to read one coherent telemetry snapshot.
        overcurrentProtection,
        raw: frame?.data || null,
        receivedAt: Date.now(),
      });
    }

    function handleRoverHostStats({ roverId, stats = {}, receivedAt = null }) {
      store.updateFrame(roverId, {
        // Host stats are Pi/Linux metadata. They live beside sensors so UI
        // consumers can render Pi health without treating it as raw Roomba
        // sensor data.
        hostStats: stats,
        hostStatsReceivedAt: Number.isFinite(receivedAt) ? receivedAt : Date.now(),
      });
    }

    function handleState({ roverId, state }) {
      store.updateFrame(roverId, { roverState: state });
    }

    function handleDocking({ roverId, docking }) {
      store.updateFrame(roverId, { docking });
    }

    function handleRoster(rovers) {
      const present = new Set();
      for (const rover of rovers || []) {
        present.add(rover.id);
        handleState({ roverId: rover.id, state: rover.roverState });
        handleDocking({ roverId: rover.id, docking: rover.docking });
      }
      // A rover missing from the roster has gone offline; its last state no longer applies.
      for (const id of Object.keys(store.getFrames())) {
        if (!present.has(id)) handleState({ roverId: id, state: null });
      }
    }

    socket.on('roverState', handleState);
    socket.on('dockingState', handleDocking);
    socket.on('rovers', handleRoster);
    socket.on('sensorFrame', handleSensorFrame);
    socket.on('roverHostStats', handleRoverHostStats);
    return () => {
      socket.off('roverState', handleState);
      socket.off('dockingState', handleDocking);
      socket.off('rovers', handleRoster);
      socket.off('sensorFrame', handleSensorFrame);
      socket.off('roverHostStats', handleRoverHostStats);
      store.cancelPendingUpdates();
    };
  }, [socket, store]);

  return <TelemetryContext.Provider value={store}>{children}</TelemetryContext.Provider>;
}

export function useVisualTelemetryFrames() {
  const store = useContext(TelemetryContext);
  if (!store) {
    throw new Error('useVisualTelemetryFrames must be used within TelemetryProvider');
  }
  return useSyncExternalStore(store.subscribeAllVisual, store.getFrames, () => EMPTY_FRAMES);
}

export function useTelemetryVisualPolicy(policy) {
  const store = useContext(TelemetryContext);
  if (!store) {
    throw new Error('useTelemetryVisualPolicy must be used within TelemetryProvider');
  }

  const mobile = Boolean(policy?.mobile);
  useEffect(() => {
    store.setVisualPolicy({ mobile });
    return () => {
      store.setVisualPolicy({ mobile: false });
    };
  }, [mobile, store]);
}

export function useTelemetrySelector(roverId, selector = selectFrameIdentity, equalityFn = Object.is, options = {}) {
  const store = useContext(TelemetryContext);
  if (!store) {
    throw new Error('useTelemetrySelector must be used within TelemetryProvider');
  }
  const mode = options.mode === 'visual' ? 'visual' : 'raw';
  const throttleMs = Number.isFinite(options.throttleMs) ? Math.max(0, options.throttleMs) : undefined;
  const [selectionState, setSelectionState] = useState(() => ({
    roverId,
    selector,
    value: selector(store.getFrame(roverId)),
  }));
  const renderedSelected =
    selectionState.roverId === roverId && selectionState.selector === selector
      ? selectionState.value
      : selector(store.getFrame(roverId));

  useEffect(() => {
    const publishSelected = (value) => {
      setSelectionState({ roverId, selector, value });
    };
    return store.subscribeSelector(roverId, selector, publishSelected, equalityFn, { mode, throttleMs });
  }, [equalityFn, mode, roverId, selector, store, throttleMs]);

  return renderedSelected;
}

export function useVisualTelemetrySelector(roverId, selector, equalityFn = Object.is, options = {}) {
  return useTelemetrySelector(roverId, selector, equalityFn, { ...options, mode: 'visual' });
}
