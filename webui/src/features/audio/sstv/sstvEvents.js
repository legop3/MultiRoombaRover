// Carries decoded SSTV from the rover players to the alert feed, which render in separate parts of the page.
const listeners = new Set();

export function emitSstv(message) {
  listeners.forEach((listener) => listener(message));
}

export function onSstv(listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
