import { useSyncExternalStore } from 'react';

// VIP owns the mic session while the driver HUD renders elsewhere.
const notices = new Map();
const listeners = new Set();
let current = null;

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publish() {
  current = [...notices.values()].at(-1) ?? null;
  listeners.forEach(listener => listener());
}

export function showMicConnectionNotice(status, reason) {
  const owner = Symbol();
  notices.set(owner, { status, reason });
  publish();
  function clear() {
    if (notices.delete(owner)) publish();
  }
  const duration = status === 'ready' ? 1400 : status === 'error' ? 6000 : 0;
  const timer = duration ? setTimeout(clear, duration) : null;
  return () => {
    clearTimeout(timer);
    clear();
  };
}

export function useMicConnectionNotice() {
  return useSyncExternalStore(subscribe, () => current);
}
