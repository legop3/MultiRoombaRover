// Session creation/rotation is asynchronous. This keeps a bounded copy of the
// events arriving during that gap, with their original observation times.
const MAX_PENDING_BYTES = 4 * 1024 * 1024;

function createPendingEvents() {
  let pending = [];
  let pendingBytes = 0;
  let dropped = 0;

  function keep(predicate) {
    pending = pending.filter(predicate);
    pendingBytes = pending.reduce((sum, entry) => sum + entry.bytes, 0);
  }

  return {
    add({ roverId, kind, event, timestamp }) {
      try {
        // Serialized now because the live event objects keep changing.
        const serialized = JSON.stringify(event);
        const bytes = Buffer.byteLength(serialized);
        if (pendingBytes + bytes > MAX_PENDING_BYTES) {
          dropped += 1;
          return;
        }
        pending.push({ roverId, kind, serialized, timestamp, bytes });
        pendingBytes += bytes;
      } catch { dropped += 1; }
    },
    keepOnly(isWantedRover) {
      keep((entry) => isWantedRover(entry.roverId));
    },
    take(roverId) {
      const taken = pending.filter((entry) => entry.roverId === roverId);
      keep((entry) => entry.roverId !== roverId);
      return taken.map(({ kind, serialized, timestamp }) => ({ kind, event: JSON.parse(serialized), timestamp }));
    },
    takeDroppedCount() {
      const count = dropped;
      dropped = 0;
      return count;
    },
    clear() {
      pending = [];
      pendingBytes = 0;
    },
  };
}

module.exports = { createPendingEvents };
