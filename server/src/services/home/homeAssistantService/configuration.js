// Home Assistant Configuration
// Purpose: Defines the shared Home Assistant connection and the Neato, lift, entity, and button mappings that use it.
// Scope: Keeps this connected configuration tree together without initializing any integration service.
const { strictObject, string, boolean, integer } = require('../../../configuration/schemaHelpers');
const neato = require('../neatoService/configuration');
const lift = require('../liftService/configuration');

module.exports = {
  key: 'homeAssistant',
  feature: true,
  // Retain the actual child definitions so generic configuration metadata can
  // discover their feature switches without repeating nested paths centrally.
  nestedDefinitions: [neato, lift],
  defaultValue: {
    enabled: false,
    url: 'http://127.0.0.1:8123',
    token: '',
    publishedEntities: { enabled: false, allowControl: false, deviceName: 'MultiRoombaRover' },
    entities: [],
    buttons: [],
    [neato.key]: neato.defaultValue,
    [lift.key]: lift.defaultValue,
  },
  schema: strictObject({
    enabled: boolean({ description: 'Immediately connects to Home Assistant and enables everything in this section.' }),
    url: string({ title: 'Server URL', description: 'Base URL of the Home Assistant server.', format: 'uri', maxLength: 2048 }),
    token: string({ title: 'Long-lived access token', description: 'Create this from a Home Assistant administrator account; device buttons and published entities need administrator access. The saved value is never returned to the browser.', examples: ['REPLACE_WITH_LONG_LIVED_TOKEN'], writeOnly: true, maxLength: 20000 }),
    publishedEntities: strictObject({
      enabled: boolean({ description: 'Adds this server and each rover to Home Assistant as devices. Requires the MQTT integration in Home Assistant.' }),
      allowControl: boolean({ title: 'Allow control', description: 'Lets Home Assistant change the access mode, including leaving lockdown, and also locks, messages, and room-light settings. When off, Home Assistant can only view them.' }),
      deviceName: string({ title: 'Device name', description: 'Name of the server device in Home Assistant. Every server sharing one Home Assistant needs a different name.', pattern: '[A-Za-z0-9]', maxLength: 80 }),
    }, {
      title: 'Published entities',
      description: 'Shows rover server information and controls inside Home Assistant.',
      required: ['enabled', 'allowControl', 'deviceName'],
    }),
    entities: {
      type: 'array',
      title: 'Room lights',
      description: 'Home Assistant lights and switches exposed to the room-light controls and button-box actions.',
      items: strictObject({
        id: string({ title: 'Entity', description: 'Light or switch to control.', examples: ['light.lab_main'], minLength: 1, maxLength: 255 }),
        name: string({ description: 'Human-readable name shown for this entity in the rover UI.', examples: ['Lab Lights'], minLength: 1, maxLength: 120 }),
        type: string({ description: 'Control behavior to expose: lights receive brightness-aware commands, while switches receive simple on and off commands.', enum: ['light', 'switch'] }),
      }, {
        description: 'One Home Assistant entity that the rover server can display and control.',
        required: ['id', 'name'],
      }),
    },
    buttons: {
      type: 'array',
      title: 'Physical buttons',
      description: 'Runs a server action when a real button is pressed. Choose either a device button or an entity.',
      items: strictObject({
        deviceTrigger: string({ title: 'Device button', description: 'Button on a Home Assistant device, such as a remote.', maxLength: 500 }),
        entityId: string({ title: 'Or entity', description: 'Entity to watch instead, such as an event or a helper button.', examples: ['event.desk_button'], maxLength: 255 }),
        stateEquals: string({ title: 'Entity value', description: 'Only for an entity: the event type or state that counts as a press. Leave empty to accept any change.', examples: ['single'], maxLength: 255 }),
        action: string({ description: 'Raise a human alert, switch to turns mode, switch to admin mode, or toggle the room-light lock.', enum: ['humanAlert', 'modeTurns', 'modeAdmin', 'lightsLockToggle'] }),
        cooldownMs: integer({ title: 'Cooldown in milliseconds', description: 'Minimum time between accepted presses.', default: 1000, minimum: 0, maximum: 86400000 }),
      }, {
        description: 'One physical button and the server action it runs.',
        required: ['cooldownMs', 'action'],
      }),
    },
    [neato.key]: neato.schema,
    [lift.key]: lift.schema,
  }, {
    title: 'Home Assistant',
    description: 'Shared Home Assistant connection, and the lights, buttons, and devices that use it.',
    required: ['enabled', 'url', 'token', 'publishedEntities', 'entities', 'buttons', 'neato', 'lift'],
  }),
};
