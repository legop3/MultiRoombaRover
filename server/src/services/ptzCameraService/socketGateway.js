const { allowsSpectatorMedia } = require('../authService/spectatorMedia');
// Socket transport delegates policy and lifecycle decisions to the PTZ service.

// PTZ hardware use counts as server activity for the idle service. Read-only
// events (status, presets list, snapshot subscribe, turn request/release) and
// idle `{pan:0,tilt:0,zoom:0}` stop packets/heartbeats do not count. Lazy
// require avoids a load-order cycle; failures never break camera control.
function notePtzActivity(socket, event) {
  try {
    require('../idleService').noteOperatorActivity(socket, { kind: 'ptz', event });
  } catch (err) {
    // Idle bookkeeping is best-effort.
  }
}

function isPtzIdlePayload(payload = {}) {
  return (Number(payload?.pan) || 0) === 0
    && (Number(payload?.tilt) || 0) === 0
    && (Number(payload?.zoom) || 0) === 0;
}

function registerSocketGateway(deps) {
  const { io, isAdmin, participation, normalizeSocketArgs,
    runPtzTurnAction, acceptMotionIntent, getStatus, setSpotlight, setIr,
    listPresets, gotoPreset, createPreset, removePreset, passesMode,
    normalizeSnapshotIds, addSnapshotSubscription, sendSnapshotFrame,
    getSnapshot, removeSnapshotSubscriptions } = deps;
  io.on('connection', (socket) => {
    socket.on('ptzCamera:revokeOperator', (firstArg, secondArg) => {
      const { cb } = normalizeSocketArgs(firstArg, secondArg);
      if (!isAdmin(socket)) return cb({ error: 'Admin required' });
      participation.revoke('admin-revoke');
      cb({ ok: true });
    });
    socket.on('ptzCamera:requestTurn', async (firstArg, secondArg) => {
      const { cb } = normalizeSocketArgs(firstArg, secondArg);
      try { cb({ ok: true, state: await runPtzTurnAction(socket, 'request') }); }
      catch (err) { cb({ error: err.message }); }
    });
    socket.on('ptzCamera:release', async (firstArg, secondArg) => {
      const { cb } = normalizeSocketArgs(firstArg, secondArg);
      try {
        cb({ ok: true, state: await runPtzTurnAction(socket, 'release') });
      } catch (err) {
        cb({ error: err.message });
      }
    });
    socket.on('ptzCamera:motion', (firstArg, secondArg) => {
      const { payload, cb } = normalizeSocketArgs(firstArg, secondArg);
      try {
        /*
          Acknowledge acceptance of the newest desired state immediately. The
          serialized ONVIF pump deliberately runs independently of Socket.IO
          request latency so browser heartbeats cannot accumulate while waiting
          for a camera SOAP response.
        */
        cb(acceptMotionIntent(socket, payload));
        if (!isPtzIdlePayload(payload)) notePtzActivity(socket, 'motion');
      } catch (err) {
        cb({ error: err.message });
      }
    });
    socket.on('ptzCamera:status', async (firstArg, secondArg) => {
      const { cb } = normalizeSocketArgs(firstArg, secondArg);
      try {
        cb({ ok: true, status: await getStatus(socket) });
      } catch (err) {
        cb({ error: err.message });
      }
    });
    socket.on('ptzCamera:spotlight', async (firstArg, secondArg) => {
      const { payload, cb } = normalizeSocketArgs(firstArg, secondArg);
      try {
        cb({ ok: true, light: await setSpotlight(socket, payload) });
        notePtzActivity(socket, 'spotlight');
      } catch (err) {
        cb({ error: err.message });
      }
    });
    socket.on('ptzCamera:ir', async (firstArg, secondArg) => {
      const { payload, cb } = normalizeSocketArgs(firstArg, secondArg);
      try {
        cb({ ok: true, ir: await setIr(socket, payload) });
        notePtzActivity(socket, 'ir');
      } catch (err) {
        cb({ error: err.message });
      }
    });
    socket.on('ptzCamera:presets:list', async (firstArg, secondArg) => {
      const { cb } = normalizeSocketArgs(firstArg, secondArg);
      try {
        cb({ ok: true, presets: await listPresets(socket) });
      } catch (err) {
        cb({ error: err.message });
      }
    });
    socket.on('ptzCamera:preset:goto', async (firstArg, secondArg) => {
      const { payload, cb } = normalizeSocketArgs(firstArg, secondArg);
      try {
        cb(await gotoPreset(socket, payload));
        notePtzActivity(socket, 'preset:goto');
      } catch (err) {
        cb({ error: err.message });
      }
    });
    socket.on('ptzCamera:preset:create', async (firstArg, secondArg) => {
      const { payload, cb } = normalizeSocketArgs(firstArg, secondArg);
      try {
        cb(await createPreset(socket, payload));
        notePtzActivity(socket, 'preset:create');
      } catch (err) {
        cb({ error: err.message });
      }
    });
    socket.on('ptzCamera:preset:remove', async (firstArg, secondArg) => {
      const { payload, cb } = normalizeSocketArgs(firstArg, secondArg);
      try {
        cb(await removePreset(socket, payload));
        notePtzActivity(socket, 'preset:remove');
      } catch (err) {
        cb({ error: err.message });
      }
    });
    socket.on('ptzCamera:snapshotSubscribe', (firstArg, secondArg) => {
      const { payload, cb } = normalizeSocketArgs(firstArg, secondArg);
      try {
        if (!passesMode(socket) || !allowsSpectatorMedia(socket)) throw new Error('Not authorized for PTZ snapshots');
        const ids = normalizeSnapshotIds(payload);
        addSnapshotSubscription(socket, ids);
        const lastSnapshotState = getSnapshot();
        if (lastSnapshotState?.frame) sendSnapshotFrame(socket, lastSnapshotState.frame, lastSnapshotState.ts);
        cb({ ok: true, subscribed: ids });
      } catch (err) {
        cb({ error: err.message });
      }
    });
    socket.on('ptzCamera:snapshotUnsubscribe', (firstArg, secondArg) => {
      const { payload } = normalizeSocketArgs(firstArg, secondArg);
      removeSnapshotSubscriptions(socket.id, normalizeSnapshotIds(payload));
    });
    socket.on('disconnect', () => {
      participation.release(socket.id, 'disconnect');
      removeSnapshotSubscriptions(socket.id);
    });
  });
}

module.exports = { registerSocketGateway };
