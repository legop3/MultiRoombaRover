const { strictObject, boolean, string, number, integer } = require('../../../configuration/schemaHelpers');

module.exports = {
  key: 'networkHealth',
  feature: true,
  defaultValue: { enabled: false, host: '', port: 161, community: '', interfaceIndex: 1, uploadMbps: 40 },
  schema: strictObject({
    enabled: boolean({ description: 'Monitor WAN upload and browser connection health.' }),
    host: string({ description: 'Router address reachable from the server.', examples: ['192.168.1.1'], maxLength: 253 }),
    port: integer({ description: 'Router SNMP UDP port.', minimum: 1, maximum: 65535 }),
    community: string({ writeOnly: true, description: 'Read-only SNMP v2c community.', examples: ['read-only-community'], maxLength: 255 }),
    interfaceIndex: integer({ description: 'SNMP ifIndex of the outbound WAN interface.', minimum: 1, maximum: 2147483647 }),
    uploadMbps: number({ description: 'Usable internet upload capacity in megabits per second.', exclusiveMinimum: 0 }),
  }, { title: 'Network health', description: 'Correlates router traffic with interruptions experienced by viewers.' }),
};
