// Replay Configuration
// Purpose: Defines how much recent video a replay contains.
// Scope: Contains configuration metadata only and never starts a capture worker.
const { strictObject, integer } = require('../../../configuration/schemaHelpers');

module.exports = {
  key: 'replay',
  defaultValue: { durationSeconds: 20 },
  schema: strictObject({
    durationSeconds: integer({
      title: 'Replay length (seconds)',
      description: 'How many seconds before the button press each replay covers. Longer replays look worse on Discord because every replay must fit the same upload size limit. After raising this, the buffer needs that long to fill.',
      minimum: 5,
      maximum: 120,
    }),
  }, { title: 'Replays', description: 'Settings for replays requested from the website, chat, or Discord.', required: ['durationSeconds'] }),
};
