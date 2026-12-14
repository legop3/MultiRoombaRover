// Identity Permission Registry
// Purpose: Defines every positive capability that can be granted to a canonical user.
// Scope: Keeps stable database keys and operator-facing descriptions centralized so services and admin tools cannot invent mismatched permission names.
const definitions = [
  ['site', 'Can use site', true, 'Access the site with this identity.'],
  ['chat', 'Can chat', true, 'Send messages and typing indicators.'],
  ['drive', 'Drive rovers', true, 'Join and control a rover when eligible.'],
  ['restricted', 'Drive in Restricted mode', false, 'Drive while server access is restricted.'],
  ['private', 'Drive open private rovers', false, 'Join a private rover while its owner has it open.'],
  ['horn', 'Use horn', true, 'Sound the rover horn.'],
  ['accessories', 'Use accessories', true, 'Operate rover accessories and peripheral controls.'],
  ['mic', 'Use rover mic', false, 'Transmit microphone audio through the rover.'],
  ['audio', 'Play audio files', false, 'Play an uploaded audio file through the rover speaker.'],
  ['midi', 'Use MIDI beeper', false, 'Play MIDI files and live notes through the rover beeper.'],
  ['activities', 'Use activity controls', true, 'Operate Home Assistant activities and room lights.'],
  ['lift', 'Operate lift', true, 'Move the room lift.'],
  ['neato', 'Operate Neato', true, 'Control the Neato vacuum.'],
  ['barcode', 'Vote in barcode games', true, 'Vote for the next barcode game.'],
  ['room-audio', 'Listen to room audio', true, 'Listen to available room microphones.'],
  ['remote', 'Spectate remotely', true, 'Use the spectator page from outside the local network.'],
  ['ptz', 'Use PTZ camera', false, 'Enter the PTZ camera and participate in its turns.'],
  ['multi-tab', 'Use multiple driver tabs', false, 'Keep multiple driver or PTZ tabs active.'],
];
const USER_PERMISSIONS = Object.fromEntries(definitions.map(([key, label, defaultEnabled, description]) =>
  [key, { key, label, defaultEnabled, commandName: key, description }]));

function listRegisteredPermissions() {
  return Object.values(USER_PERMISSIONS).map((permission) => ({ ...permission }));
}

function requireRegisteredPermission(permissionKey) {
  const key = String(permissionKey || '').trim().toLowerCase();
  const permission = Object.values(USER_PERMISSIONS).find((entry) => (
    entry.key.toLowerCase() === key || entry.commandName.toLowerCase() === key
  ));
  if (!permission) throw new Error('Unknown user permission.');
  return permission;
}

module.exports = {
  USER_PERMISSIONS,
  listRegisteredPermissions,
  requireRegisteredPermission,
};
