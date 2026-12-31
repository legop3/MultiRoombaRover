// rover Manager access state
// Purpose: Changes who may use a rover: locks, private open/closed and private safety limits.
// Scope: Alerts, speech and events that go with those changes; privateAccess.js decides what they allow.
function createRoverAccess(deps) {
  const {
    logger,
    sendAlert,
    publishEvent,
    ALERT_COLOR,
    rovers,
    managerEvents,
    clearPrivateState,
    isPrivateRecord,
    getPrivateSafety,
    normalizePrivateSafety,
    broadcastRoster,
  } = deps;

  function sendPrivateToggleTTS(roverId, open, reason) {
    const { speakToRover } = require('../roverSpeakerService');
    let text = open ? 'Private rover is now open.' : 'Private rover is now closed.';
    if (!open && reason === 'auto_idle') text = 'Private rover closed due to inactivity.';
    else if (reason === 'button_hold') text = open ? 'Private rover opened locally.' : 'Private rover closed locally.';
    try {
      speakToRover(roverId, { text });
    } catch (err) {
      logger.warn('Private toggle TTS failed', { roverId, reason, error: err.message });
    }
  }

  function lockRover(id, locked, options = {}) {
    const record = rovers.get(id);
    if (!record) throw new Error('Unknown rover');
    const wasAllUnlocked = Array.from(rovers.values()).every((entry) => !entry.locked);
    const reason = locked ? options.reason || 'manual' : null;
    const silent = Boolean(options.silent);
    if (locked) {
      record.locked = true;
      record.lockReason = reason;
      if (!silent) {
        sendAlert({
          color: ALERT_COLOR,
          title: 'Rover Locked',
          message: `${id} locked${record.lockReason ? ` (${record.lockReason})` : ''}.`,
        });
      }
      publishEvent({ source: 'roverManager', type: 'rover.locked', payload: { roverId: id, reason: record.lockReason } });
    } else {
      record.locked = false;
      record.lockReason = null;
      if (!silent) sendAlert({ color: ALERT_COLOR, title: 'Rover Unlocked', message: `${id} unlocked.` });
      publishEvent({ source: 'roverManager', type: 'rover.unlocked', payload: { roverId: id } });
      const isAllUnlocked = Array.from(rovers.values()).every((entry) => !entry.locked);
      if (!wasAllUnlocked && isAllUnlocked) {
        publishEvent({ source: 'roverManager', type: 'rovers.allUnlocked', payload: { roverId: id } });
      }
    }
    broadcastRoster();
    managerEvents.emit('lock', { roverId: id, locked: record.locked, reason: record.lockReason });
    return record.locked;
  }

  function setPrivateOpen(id, open, options = {}) {
    const record = rovers.get(id);
    if (!record) throw new Error('Unknown rover');
    if (!isPrivateRecord(record)) throw new Error('Rover is not private');
    const nextOpen = Boolean(open);
    if (record.privateOpen === nextOpen) return nextOpen;
    record.privateOpen = nextOpen;
    const reason = options.reason || 'manual';
    const silent = Boolean(options.silent);
    if (!nextOpen) {
      clearPrivateState(id);
    }
    if (!silent) {
      sendAlert({
        color: ALERT_COLOR,
        title: nextOpen ? 'Private Rover Opened' : 'Private Rover Closed',
        message: nextOpen ? `${id} opened (${reason}).` : `${id} closed (${reason}).`,
      });
    }
    if (options.tts !== false) sendPrivateToggleTTS(id, nextOpen, reason);
    publishEvent({
      source: 'roverManager',
      type: nextOpen ? 'rover.privateOpened' : 'rover.privateClosed',
      payload: { roverId: id, reason },
    });
    managerEvents.emit('private', { roverId: id, open: nextOpen, reason });
    broadcastRoster();
    return nextOpen;
  }

  function setPrivateSafety(id, patch = {}, options = {}) {
    const record = rovers.get(id);
    if (!record) throw new Error('Unknown rover');
    if (!isPrivateRecord(record)) throw new Error('Rover is not private');
    const current = getPrivateSafety(record);
    const next = normalizePrivateSafety({ ...current, ...(patch || {}) });
    record.privateSafety = next;
    const reason = options.reason || 'manual';
    managerEvents.emit('privateSafety', { roverId: id, reason, safety: next });
    broadcastRoster();
    return next;
  }

  return { lockRover, setPrivateOpen, setPrivateSafety };
}

module.exports = { createRoverAccess };
