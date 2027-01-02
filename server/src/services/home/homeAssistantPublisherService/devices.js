// Home Assistant Published Devices
// Purpose: Describes the server and rover devices shown in Home Assistant, their live values, and their commands.
// Scope: Knows rover-server features only; index.js owns delivery through MQTT.
const io = require('../../../globals/io');
const { MODES, getMode, setMode } = require('../../access/modeManager');
const { getRole } = require('../../access/roleService');
const { getNickname } = require('../../access/nicknameService');
const { sendSystemMessage } = require('../../chat/chatService');
const { getAdminReason, setAdminReason, clearAdminReason } = require('../../notices/adminReasonService');
const { getGlobalObjective, setGlobalObjective, clearGlobalObjective } = require('../../notices/globalObjectiveService');
const { rovers, lockRover } = require('../../rovers/roverManager');
const { getActiveDrivers } = require('../../rovers/turnService');
const { speakToRover, speakToPublicRovers } = require('../../rovers/roverSpeakerService');
const greenMode = require('../greenModeService');
const { getLightPolicyState, setLightsLockedOn } = require('../homeAssistantService');
const { isServerIdle } = require('../idleService');

const ACTOR = 'home-assistant';
const NOTICE_MAX_LENGTH = 240;

const onOff = (value) => (value ? 'ON' : 'OFF');
// Home Assistant shows the text "None" as an unknown value.
const orNone = (value) => value ?? 'None';

/*
  A value that Home Assistant may also change is published as a control when
  allowed and as a plain reading otherwise. The two use different keys because
  Home Assistant cannot change the type of an existing entity.
*/
function controllable(allowControl, key, control, reading) {
  return allowControl
    ? { [`${key}_control`]: { ...control, value: key, command: key } }
    : { [key]: { ...reading, value: key } };
}

const switchOrBinary = (allowControl, key, options) => controllable(
  allowControl, key, { platform: 'switch', ...options }, { platform: 'binary_sensor', ...options },
);

const noticeEntity = (allowControl, key, options) => controllable(
  allowControl, key, { platform: 'text', min: 0, max: NOTICE_MAX_LENGTH, ...options }, { platform: 'sensor', ...options },
);

function serverEntities(allowControl) {
  return {
    ...controllable(
      allowControl,
      'mode',
      { platform: 'select', options: Object.values(MODES), name: 'Access mode', icon: 'mdi:shield-account' },
      { platform: 'sensor', name: 'Access mode', icon: 'mdi:shield-account' },
    ),
    ...noticeEntity(allowControl, 'admin_reason', { name: 'Admin reason', icon: 'mdi:message-alert' }),
    ...noticeEntity(allowControl, 'objective', { name: 'Objective', icon: 'mdi:flag-checkered' }),
    ...switchOrBinary(allowControl, 'lights_locked', { name: 'Room lights locked', icon: 'mdi:lightbulb-on' }),
    ...switchOrBinary(allowControl, 'green_mode', { name: 'Green mode', icon: 'mdi:palette' }),
    ...(allowControl ? {
      chat: { platform: 'notify', name: 'Send chat message', icon: 'mdi:chat', command: 'chat' },
      speak: { platform: 'notify', name: 'Speak on all rovers', icon: 'mdi:bullhorn', command: 'speak' },
    } : {}),
    users: { platform: 'sensor', name: 'Users', icon: 'mdi:account-group', state_class: 'measurement', value: 'users' },
    spectators: { platform: 'sensor', name: 'Spectators', icon: 'mdi:eye', state_class: 'measurement', value: 'spectators' },
    drivers: { platform: 'sensor', name: 'Active drivers', icon: 'mdi:steering', state_class: 'measurement', value: 'drivers' },
    rovers_online: { platform: 'sensor', name: 'Rovers online', icon: 'mdi:robot-vacuum', state_class: 'measurement', value: 'rovers_online' },
    idle: { platform: 'binary_sensor', name: 'Idle', icon: 'mdi:sleep', value: 'idle' },
  };
}

function roverEntities(allowControl) {
  return {
    battery: { platform: 'sensor', name: 'Battery', device_class: 'battery', unit_of_measurement: '%', state_class: 'measurement', value: 'battery' },
    charging: { platform: 'binary_sensor', name: 'Charging', device_class: 'battery_charging', value: 'charging' },
    docked: { platform: 'binary_sensor', name: 'Docked', icon: 'mdi:home-import-outline', value: 'docked' },
    needs_help: { platform: 'binary_sensor', name: 'Needs help', device_class: 'problem', value: 'needs_help' },
    driver: { platform: 'sensor', name: 'Driver', icon: 'mdi:steering', value: 'driver' },
    ...switchOrBinary(allowControl, 'locked', { name: 'Locked', icon: 'mdi:lock' }),
    ...(allowControl ? { speak: { platform: 'notify', name: 'Speak', icon: 'mdi:bullhorn', command: 'speak' } } : {}),
  };
}

// In turns mode several people can share a rover, but only one is driving.
function getDriverSocket(record) {
  const active = getActiveDrivers()[record.id];
  const socketId = record.drivers.has(active) ? active : record.drivers.values().next().value;
  return socketId ? io.sockets.sockets.get(socketId) : null;
}

const isOnline = (record) => Boolean(record.ws);

function getServerState() {
  const sockets = Array.from(io.sockets.sockets.values());
  const records = Array.from(rovers.values());
  const spectators = sockets.filter((socket) => getRole(socket) === 'spectator').length;
  return {
    mode: getMode(),
    admin_reason: getAdminReason()?.text || '',
    objective: getGlobalObjective()?.text || '',
    lights_locked: onOff(getLightPolicyState().locked),
    green_mode: onOff(greenMode.isEnabled()),
    users: sockets.length - spectators,
    spectators,
    drivers: records.filter(getDriverSocket).length,
    rovers_online: records.filter(isOnline).length,
    idle: onOff(isServerIdle()),
  };
}

function getRoverState(record) {
  const state = record.roverState;
  const driver = getDriverSocket(record);
  return {
    online: onOff(isOnline(record)),
    battery: orNone(state?.battery?.percent),
    charging: onOff(state?.battery?.charging),
    docked: onOff(state?.docked),
    needs_help: onOff(record.needsHelp),
    driver: driver ? getNickname(driver) || 'Unnamed driver' : 'None',
    locked: onOff(record.locked),
  };
}

function getRovers() {
  return Array.from(rovers.values()).map((record) => ({
    id: String(record.id),
    name: record.meta?.name || String(record.id),
    state: getRoverState(record),
  }));
}

function setNotice(text, set, clear) {
  const meta = { by: ACTOR };
  if (text.trim()) set(text, meta);
  else clear(meta);
}

const serverCommands = {
  // Home Assistant is trusted like the physical buttons, including for lockdown.
  mode: (value) => setMode(value, { data: { user: { username: ACTOR } } }, { force: true }),
  admin_reason: (value) => setNotice(value, setAdminReason, clearAdminReason),
  objective: (value) => setNotice(value, setGlobalObjective, clearGlobalObjective),
  lights_locked: (value) => setLightsLockedOn(value === 'ON', { source: ACTOR }),
  green_mode: (value) => greenMode.setEnabled(value === 'ON', { source: ACTOR }),
  chat: (value) => sendSystemMessage(value, { nickname: 'Home Assistant' }),
  speak: (value) => speakToPublicRovers(value),
};

const roverCommands = {
  locked: (roverId, value) => lockRover(roverId, value === 'ON', { reason: ACTOR }),
  speak: (roverId, value) => speakToRover(roverId, { text: value }),
};

module.exports = {
  serverEntities,
  roverEntities,
  getServerState,
  getRovers,
  serverCommands,
  roverCommands,
};
