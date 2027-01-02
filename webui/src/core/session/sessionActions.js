// Session Actions
// Purpose: Every request the web UI can make of the server through the session socket, grouped by feature.
import { readAdminSessionToken, saveAdminSessionToken } from '../socket/socket.js';
import { addAlert } from './sessionFeeds.js';

export function createSessionActions(socket, store) {
  const emitWithAck = (event, payload = {}) =>
    new Promise((resolve, reject) => {
      socket.emit(event, payload, (resp = {}) => {
        if (resp.error) {
          reject(new Error(resp.error));
        } else {
          resolve(resp);
        }
      });
    });

  return {
    // Sign-in and identity
    login: async (username, password, remember = false) => {
      const result = await emitWithAck('auth:login', { username, password, remember });
      saveAdminSessionToken(result.adminSessionToken);
      return result;
    },
    logout: async () => {
      const token = readAdminSessionToken();
      await emitWithAck('auth:logout');
      if (readAdminSessionToken() === token) saveAdminSessionToken(null);
    },
    identifySession: ({ cookieUserId, fingerprintId, nickname, overseerEnabled, identitySurface } = {}) =>
      emitWithAck('session:identify', { cookieUserId, fingerprintId, nickname, overseerEnabled, identitySurface }),
    setNickname: (nickname) => emitWithAck('nickname:set', { nickname }),

    // Roles and rover assignment
    setRole: (role) => emitWithAck('session:setRole', { role }),
    requestControl: (roverId, options = {}) =>
      emitWithAck('session:requestControl', { roverId, ...options }),
    releaseControl: (roverId) => emitWithAck('session:releaseControl', { roverId }),
    subscribeAll: () => emitWithAck('session:subscribeAll'),
    requestPrivateRoverAccess: (roverId) =>
      emitWithAck('session:privateRover:requestAccess', { roverId }),
    rebootOwnRover: () => emitWithAck('session:rebootOwnRover'),

    // Server administration
    lockRover: (roverId, locked) => emitWithAck('session:lockRover', { roverId, locked }),
    setMode: (mode) => emitWithAck('setMode', { mode }),
    setGlobalObjective: (text) => emitWithAck('globalObjective:set', { text }),
    setAdminReason: (text) => emitWithAck('adminReason:set', { text }),
    rebootRover: (roverId) =>
      emitWithAck('command', { roverId, type: 'reboot', data: { reboot: {} } }),
    // Rover updates are intentionally parameter-free from the browser. Roverd
    // owns the git pull + installer sequence so the admin UI can request
    // maintenance without becoming a remote shell.
    updateRover: (roverId) =>
      emitWithAck('command', { roverId, type: 'update' }),
    // Bulk rover updates stay server-owned so the admin browser sends one
    // intent, then the server checks privileges and fans out the same fixed
    // update command to every currently connected rover.
    updateAllRovers: () => emitWithAck('command:updateAllRovers'),
    setPrivateSafety: (roverId, safety = {}) =>
      emitWithAck('session:privateSafety:set', { roverId, safety }),
    setOperatingMode: (operatingMode) => emitWithAck('session:setOperatingMode', { operatingMode }),

    // Rover audio
    playRoverFile: ({ roverId, name, mime, audio }) =>
      emitWithAck('roverFile:play', { roverId, name, mime, audio }),
    stopRoverFile: (roverId) => emitWithAck('roverFile:stop', { roverId }),
    sendRoverSstv: (roverId) => emitWithAck('roverSstv:send', { roverId }),
    stopRoverSstv: (roverId) => emitWithAck('roverSstv:stop', { roverId }),
    startRoverMic: (roverId) => emitWithAck('roverMic:start', { roverId }),
    readyRoverMic: (roverId, token) => emitWithAck('roverMic:ready', { roverId, token }),
    stopRoverMic: (roverId, token) => emitWithAck('roverMic:stop', { roverId, token }),
    setSpeakerSourceGains: (gains) => emitWithAck('speaker:sourceGains', gains),
    setSpeaker: (roverId, settings) => emitWithAck('speaker:set', { roverId, ...settings }),

    // Home Assistant, vacuum and lift
    // Activity controls are driven by HA broadcasts, not acknowledgements.
    // Skip disconnected edits instead of buffering and replaying stale
    // values when the browser reconnects.
    homeAssistantActivityAct: (id, value) => {
      if (socket.connected) socket.emit('homeAssistantActivities:act', { id, value });
    },
    homeAssistantToggle: (entityId) => emitWithAck('homeAssistant:toggle', { entityId }),
    homeAssistantSetState: (entityId, state) =>
      emitWithAck('homeAssistant:setState', { entityId, state }),
    // The browser deals in CSS-friendly hex strings; the server converts that
    // to Home Assistant's rgb_color service payload.
    homeAssistantSetLightColor: (entityId, colorHex) =>
      emitWithAck('homeAssistant:lightColor', { entityId, colorHex }),
    homeAssistantSetLightWhite: (entityId) =>
      emitWithAck('homeAssistant:lightWhite', { entityId }),
    neatoStart: () => emitWithAck('neato:start'),
    neatoSendHome: () => emitWithAck('neato:sendHome'),
    neatoLocate: () => emitWithAck('neato:locate'),
    neatoClearErrors: () => emitWithAck('neato:clearErrors'),
    neatoPowerCycle: () => emitWithAck('neato:powerCycle'),
    neatoSetNavigationMode: (mode) => emitWithAck('neato:setNavigationMode', { mode }),
    liftUp: () => emitWithAck('lift:up'),
    liftDown: () => emitWithAck('lift:down'),

    // PTZ camera
    ptzRequestTurn: () => emitWithAck('ptzCamera:requestTurn'),
    ptzRelease: () => emitWithAck('ptzCamera:release'),
    ptzRevokeOperator: () => emitWithAck('ptzCamera:revokeOperator'),
    ptzSpotlight: (payload = {}) => emitWithAck('ptzCamera:spotlight', payload),
    ptzIr: (payload = {}) => emitWithAck('ptzCamera:ir', payload),
    ptzListPresets: () => emitWithAck('ptzCamera:presets:list'),
    ptzGotoPreset: (payload = {}) => emitWithAck('ptzCamera:preset:goto', payload),
    ptzCreatePreset: (payload = {}) => emitWithAck('ptzCamera:preset:create', payload),
    ptzRemovePreset: (payload = {}) => emitWithAck('ptzCamera:preset:remove', payload),

    // Replays
    triggerReplay: (sourcesOrPayload = [], title = '') => {
      if (sourcesOrPayload && typeof sourcesOrPayload === 'object' && !Array.isArray(sourcesOrPayload)) {
        return emitWithAck('replay:trigger', sourcesOrPayload);
      }
      return emitWithAck('replay:trigger', { sources: sourcesOrPayload, title });
    },
    clearLatestReplay: () =>
      store.setState((prev) => (prev.latestReplay ? { ...prev, latestReplay: null } : prev)),

    // Overseer
    overseerControl: (action, controls = {}) =>
      emitWithAck('overseer:control', { controls: { action, ...controls } }),

    // Local alerts
    pushAlert: (alert) =>
      addAlert(store, { ...alert, id: alert.id || Math.random().toString(36).slice(2) }),
  };
}
