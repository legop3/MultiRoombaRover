// Idle Service Constants
// Purpose: Defines idle timing and command constants used by idle automation workflows.
// Scope: Centralizes immutable configuration for trigger windows and rover command payloads.
// IDLE_TIMEOUT_MS: server is idle after this long with no rover or PTZ operator activity.
const IDLE_TIMEOUT_MS = 2 * 60 * 1000;
const HEADLIGHT_DISABLE_ACTION = 'off';
const LASER_DISABLE_ACTION = 'off';

module.exports = {
  IDLE_TIMEOUT_MS,
  HEADLIGHT_DISABLE_ACTION,
  LASER_DISABLE_ACTION,
};
