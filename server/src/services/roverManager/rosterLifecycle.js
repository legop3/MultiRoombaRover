// rover Manager roster lifecycle
// Purpose: Manages rover record lifecycle, lock/private state transitions, and roster broadcasting.
// Scope: Keeps runtime behavior unchanged while isolating roster mutation and fanout concerns.
function createRosterLifecycle(deps) {
  const {
    io,
    logger,
    publishEvent,
    turnService,
    DEFAULT_PRIVATE_SAFETY,
    rovers,
    spectatorSockets,
    managerEvents,
    privateButtonStates,
    clearPrivateState,
    parsePrivateMeta,
    isPrivateRecord,
    isPrivateOpen,
    getPrivateSafety,
    isRoverVisibleToSocket,
    normalizePrivateSafety,
    stopDockGuard,
    removeRoverDrivers,
  } = deps;

  function ensureRecord(id) {
    if (!rovers.has(id)) {
      rovers.set(id, {
        id,
        meta: null,
        ws: null,
        lastSensor: null,
        lastHostStats: null,
        lastBumpAt: null,
        drivers: new Set(),
        locked: false,
        lockReason: null,
        batteryState: null,
        roverState: null,
        room: `rover:${id}`,
        lastSeen: Date.now(),
        lastMovementAt: Date.now(),
        // Help state belongs to the live rover record so every roster consumer
        // sees one server-authoritative answer. The monitoring service owns why
        // the flag changes; roverManager only owns publishing the roster field.
        needsHelp: false,
        private: { enabled: false },
        privateOpen: true,
        privateSafety: { ...DEFAULT_PRIVATE_SAFETY },
      });
    }
    return rovers.get(id);
  }

  function upsertRover(meta, ws) {
    const id = meta.name || meta.id;
    if (!meta.cameraServo) {
      logger.info('Rover hello missing camera servo block', { id, keys: Object.keys(meta || {}) });
    } else {
      logger.info('Rover hello camera servo', { id, servo: meta.cameraServo });
    }
    const isNew = !rovers.has(id);
    const record = ensureRecord(id);
    record.meta = meta;
    record.ws = ws;
    record.lastSeen = Date.now();
    const privateMeta = parsePrivateMeta(meta);
    const wasPrivate = isPrivateRecord(record);
    record.private = privateMeta;
    record.privateSafety = normalizePrivateSafety(privateMeta.safety);
    if (privateMeta.enabled) {
      if (isNew || !wasPrivate) record.privateOpen = false;
    } else {
      record.privateOpen = true;
    }
    record.roverState = null;
    record.batteryState = null;
    rovers.set(id, record);
    // Listeners to 'upsert' may send to the rover's room straight away.
    syncSpectatorRooms();
    managerEvents.emit('rover', { roverId: id, action: 'upsert', record });
    if (isNew) publishEvent({ source: 'roverManager', type: 'rover.online', payload: { roverId: id } });
    broadcastRoster();
    return record;
  }

  function removeRover(id) {
    const record = rovers.get(id);
    if (!record) return;
    /*
      Remove the public record before emitting driver-removal events. Any
      session sync caused by those events must already see this rover as
      offline, while removeRoverDrivers still receives the captured record so
      it can clean the reverse membership index and Socket.IO room membership.
    */
    require('../dockingService').disconnect(record);
    record.roverState = null;
    record.batteryState = null;
    rovers.delete(id);
    removeRoverDrivers(id, record);
    stopDockGuard(id);
    privateButtonStates.delete(id);
    clearPrivateState(id);
    turnService.cleanupRover(id);
    spectatorSockets.forEach((socketId) => {
      const sock = io.sockets.sockets.get(socketId);
      sock?.leave(record.room);
    });
    broadcastRoster();
    managerEvents.emit('rover', { roverId: id, action: 'removed' });
    publishEvent({ source: 'roverManager', type: 'rover.offline', payload: { roverId: id } });
  }

  function getRoster() {
    return Array.from(rovers.values()).map((record) => ({
      id: record.id,
      name: record.meta?.name || record.id,
      description: record.meta?.description,
      ipAddress: record.ws?.peerAddress || null,
      color: record.meta?.color || null,
      battery: record.meta?.battery,
      batteryState: record.batteryState,
      maxWheelSpeed: record.meta?.maxWheelSpeed,
      media: record.meta?.media,
      cameraServo: record.meta?.cameraServo,
      audio: record.meta?.audio,
      speaker: record.roverState?.speaker ?? record.meta?.speaker,
      // Generic peripheral metadata is already reduced by roverd to the fields
      // the browser needs: stable process-local IDs, display names, and ordered
      // controls. Preserve that order here instead of rebuilding the inventory,
      // because ESP32 registration order is also the driver's display order.
      peripherals: Array.isArray(record.meta?.peripherals) ? record.meta.peripherals : [],
      headlight: record.meta?.headlight,
      laser: record.meta?.laser,
      roverState: record.roverState,
      docking: require('../dockingService').snapshot(record),
      locked: record.locked || (isPrivateRecord(record) && !isPrivateOpen(record)),
      lockReason: record.lockReason || (isPrivateRecord(record) && !isPrivateOpen(record) ? 'private' : null),
      needsHelp: Boolean(record.needsHelp),
      lastSeen: record.lastSeen,
      private: isPrivateRecord(record)
        ? { enabled: true, open: isPrivateOpen(record), safety: getPrivateSafety(record) }
        : { enabled: false, open: true, safety: getPrivateSafety(record) },
    }));
  }

  function getRosterForSocket(socket) {
    return getRoster().filter((entry) => {
      const record = rovers.get(String(entry.id));
      return isRoverVisibleToSocket(record, socket);
    });
  }

  function syncSpectatorRooms() {
    spectatorSockets.forEach((socketId) => {
      const socket = io.sockets.sockets.get(socketId);
      if (!socket) return;
      for (const record of rovers.values()) {
        if (isRoverVisibleToSocket(record, socket)) socket.join(record.room);
        else socket.leave(record.room);
      }
    });
  }

  function broadcastRoster() {
    syncSpectatorRooms();
    io.sockets.sockets.forEach((socket) => {
      socket.emit('rovers', getRosterForSocket(socket));
    });
  }

  function setRoverState(roverId, state) {
    const record = rovers.get(roverId);
    if (!record || !state || typeof state !== 'object' || Array.isArray(state)) return;
    if (!require('../../helpers/roverState').validState(state)) return;
    const previous = record.roverState;
    record.roverState = state;
    record.batteryState = require('../../helpers/roverState').batteryView(state);
    require('../dockingService').processState(record);
    managerEvents.emit('state', { roverId, state, previous, record, batteryState: record.batteryState });
    io.to(record.room).emit('roverState', { roverId, state });
    broadcastRoster();
    managerEvents.emit('rover', { roverId, action: 'roverState', record });
  }

  function setNeedsHelp(roverId, needsHelp) {
    const record = rovers.get(String(roverId));
    if (!record) return false;
    const next = Boolean(needsHelp);
    if (record.needsHelp === next) return false;

    // Emit both roster fanout forms used by the application. The lightweight
    // `rovers` event updates direct roster listeners immediately, while the
    // manager event asks sessionService to rebuild complete session snapshots.
    record.needsHelp = next;
    broadcastRoster();
    managerEvents.emit('help', { roverId: record.id, needsHelp: next });
    return true;
  }

  function handleHostStats(roverId, msg = {}) {
    const record = rovers.get(roverId);
    if (!record) return;
    const stats = msg && typeof msg.stats === 'object' && msg.stats ? msg.stats : {};
    const receivedAt = Date.now();

    // Host stats describe the Pi/Linux side of a rover, so they are stored
    // separately from lastSensor and emitted on their own browser event. That
    // keeps raw Roomba sensor frames from becoming a mixed metadata channel.
    record.lastHostStats = {
      raw: msg,
      stats,
      receivedAt,
    };
    record.lastSeen = receivedAt;

    io.to(record.room).volatile.emit('roverHostStats', {
      roverId,
      stats,
      receivedAt,
    });
    managerEvents.emit('hostStats', { roverId, stats, receivedAt });
  }

  function canSeeRover(roverId, socket) {
    const record = rovers.get(String(roverId));
    return isRoverVisibleToSocket(record, socket);
  }

  function canRequestControl(roverId, socket, options = {}) {
    const record = rovers.get(String(roverId));
    const denied = deps.getControlDenialReason(record, socket, options);
    return { ok: !denied, reason: denied || null };
  }

  return {
    ensureRecord,
    upsertRover,
    removeRover,
    getRoster,
    getRosterForSocket,
    syncSpectatorRooms,
    broadcastRoster,
    setNeedsHelp,
    setRoverState,
    handleHostStats,
    canSeeRover,
    canRequestControl,
  };
}

module.exports = {
  createRosterLifecycle,
};
