const { allowsSpectatorMedia } = require('../../access/authService/spectatorMedia');
// Socket transport delegates policy and lifecycle decisions to the PTZ service.

// PTZ hardware use counts as server activity for the idle service. Read-only
// events (presets list, snapshot subscribe, turn request/release) and
// idle `{pan:0,tilt:0,zoom:0}` stop packets/heartbeats do not count. Lazy
// require avoids a load-order cycle; failures never break camera control.
function notePtzActivity(socket, event) {
  try {
    require('../../home/idleService').noteOperatorActivity(socket, { kind: 'ptz', event });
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
  const { io, isAdmin, participation,
    runPtzTurnAction, acceptMotionIntent, setSpotlight, setIr,
    listPresets, gotoPreset, createPreset, removePreset, passesMode,
    normalizeSnapshotIds, addSnapshotSubscription, sendSnapshotFrame,
    getSnapshot, removeSnapshotSubscriptions } = deps;
  io.on('connection', (socket) => {
    // Every handler answers with its result or one `{ error }` reply. Hardware
    // actions also reset the idle timer, but only after they are accepted.
    function handle(event, action, activity = null) {
      socket.on(`ptzCamera:${event}`, async (payload = {}, cb = () => {}) => {
        try {
          cb(await action(payload));
          if (activity) notePtzActivity(socket, activity);
        } catch (err) {
          cb({ error: err.message });
        }
      });
    }

    handle('revokeOperator', () => {
      if (!isAdmin(socket)) throw new Error('Admin required');
      participation.revoke('admin-revoke');
      return { ok: true };
    });
    handle('requestTurn', async () => ({ ok: true, state: await runPtzTurnAction(socket, 'request') }));
    handle('release', async () => ({ ok: true, state: await runPtzTurnAction(socket, 'release') }));
    socket.on('ptzCamera:motion', (payload = {}, cb = () => {}) => {
      try {
        /*
          Acknowledge acceptance of the newest desired state immediately. The
          serialized ONVIF pump deliberately runs independently of Socket.IO
          request latency so browser heartbeats cannot accumulate while waiting
          for a camera SOAP response. This stays synchronous so rapid motion
          intents are always applied in the order they arrived.
        */
        cb(acceptMotionIntent(socket, payload));
        if (!isPtzIdlePayload(payload)) notePtzActivity(socket, 'motion');
      } catch (err) {
        cb({ error: err.message });
      }
    });
    handle('spotlight', async (payload) => ({ ok: true, light: await setSpotlight(socket, payload) }), 'spotlight');
    handle('ir', async (payload) => ({ ok: true, ir: await setIr(socket, payload) }), 'ir');
    handle('presets:list', async () => ({ ok: true, presets: await listPresets(socket) }));
    handle('preset:goto', (payload) => gotoPreset(socket, payload), 'preset:goto');
    handle('preset:create', (payload) => createPreset(socket, payload), 'preset:create');
    handle('preset:remove', (payload) => removePreset(socket, payload), 'preset:remove');
    handle('snapshotSubscribe', (payload) => {
      if (!passesMode(socket) || !allowsSpectatorMedia(socket)) throw new Error('Not authorized for PTZ snapshots');
      const ids = normalizeSnapshotIds(payload);
      addSnapshotSubscription(socket, ids);
      const lastSnapshotState = getSnapshot();
      if (lastSnapshotState?.frame) sendSnapshotFrame(socket, lastSnapshotState.frame, lastSnapshotState.ts);
      return { ok: true, subscribed: ids };
    });
    handle('snapshotUnsubscribe', (payload) => {
      removeSnapshotSubscriptions(socket.id, normalizeSnapshotIds(payload));
      return { ok: true };
    });
    socket.on('disconnect', () => {
      participation.release(socket.id, 'disconnect');
      removeSnapshotSubscriptions(socket.id);
    });
  });
}

module.exports = { registerSocketGateway };
