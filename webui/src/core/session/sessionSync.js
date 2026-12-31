// Session Sync
// Purpose: Keeps the stored session tree in step with the server's snapshots and patches.
import { immutableJSONPatch } from 'immutable-json-patch';
import { listen } from '../socket/listen.js';

function isPlainObject(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function shareUnchangedTree(previous, next) {
  if (Object.is(previous, next)) return previous;

  if (Array.isArray(previous) && Array.isArray(next)) {
    if (previous.length !== next.length) {
      // Different lengths mean the array shape changed. We still reconcile each
      // shared index because unchanged entries should keep their identity even
      // when siblings are added or removed.
      return next.map((value, idx) => shareUnchangedTree(previous[idx], value));
    }

    let changed = false;
    const reconciled = next.map((value, idx) => {
      const sharedValue = shareUnchangedTree(previous[idx], value);
      if (sharedValue !== previous[idx]) changed = true;
      return sharedValue;
    });

    // Returning the previous array is the key optimization: selectors that read
    // this slice use Object.is by default, so preserving the array reference
    // prevents subscribers from updating when the server sent equivalent data.
    return changed ? reconciled : previous;
  }

  if (isPlainObject(previous) && isPlainObject(next)) {
    const previousKeys = Object.keys(previous);
    const nextKeys = Object.keys(next);
    const sameKeyCount = previousKeys.length === nextKeys.length;
    let changed = !sameKeyCount;
    const reconciled = {};

    for (const key of nextKeys) {
      const hadKey = Object.prototype.hasOwnProperty.call(previous, key);
      const sharedValue = shareUnchangedTree(previous[key], next[key]);
      reconciled[key] = sharedValue;

      // A new key or a different child reference means this object must get a
      // new reference, but unchanged child objects are still reused. This keeps
      // updates precise without hardcoding any knowledge of session fields.
      if (!hadKey || sharedValue !== previous[key]) {
        changed = true;
      }
    }

    return changed ? reconciled : previous;
  }

  // Socket payloads should be JSON-shaped, but primitives and any non-plain
  // objects that reach this helper are safest treated as replace-by-value. That
  // avoids accidentally reusing mutable class instances or browser objects.
  return next;
}

export function attachSessionSync(socket, store) {
  let revision = null;
  let awaitingSnapshot = false;

  function requestSnapshot() {
    if (awaitingSnapshot) return;
    awaitingSnapshot = true;
    socket.emit('session:resync');
  }

  const detach = listen(socket, {
    connect: () => {
      store.setState((prev) => (prev.connected ? prev : { ...prev, connected: true }));
    },
    disconnect: () => {
      revision = null;
      awaitingSnapshot = false;
      store.setState((prev) => (prev.connected ? { ...prev, connected: false } : prev));
    },
    'session:sync': (payload, nextRevision) => {
      revision = nextRevision;
      awaitingSnapshot = false;
      store.setState((prev) => {
        const session = shareUnchangedTree(prev.session, payload);

        // If the server sync is equivalent to the current session tree, keep the
        // entire app state reference. That skips the subscriber loop completely
        // instead of relying on each component to reject no-op updates itself.
        return session === prev.session ? prev : { ...prev, session };
      });
    },
    'session:patch': ({ revision: nextRevision, operations }) => {
      if (awaitingSnapshot) return;
      if (revision === null || nextRevision !== revision + 1) {
        requestSnapshot();
        return;
      }
      let session;
      try {
        session = immutableJSONPatch(store.getState().session, operations);
      } catch {
        requestSnapshot();
        return;
      }
      revision = nextRevision;
      store.setState({ session });
    },
  });

  // A provider mounted on an already connected socket may have missed its snapshot.
  if (socket.connected) requestSnapshot();
  return detach;
}
