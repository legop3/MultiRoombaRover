// Home Assistant Runtime State
// Purpose: Stores shared mutable runtime state and constants for Home Assistant integration.
const EventEmitter = require('events');

const events = new EventEmitter();
const entityConfig = new Map();
const entityState = new Map();

const HA_BUTTON_EVENT_TYPE = 'ha.button.action';
const DEFAULT_WHITE_KELVIN = 4000;

const runtime = {
  latestEntitySnapshot: {},
  enabled: false,
  connected: false,
  lightsLockState: null,
};

module.exports = {
  events,
  entityConfig,
  entityState,
  HA_BUTTON_EVENT_TYPE,
  DEFAULT_WHITE_KELVIN,
  runtime,
};
