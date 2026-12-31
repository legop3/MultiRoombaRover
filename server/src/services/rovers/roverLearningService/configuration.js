// Metadata only: loading the configuration must never start the learning runtime.
const { strictObject, boolean, integer, number } = require('../../../configuration/schemaHelpers');

module.exports = {
  key: 'roverLearning',
  feature: true,
  defaultValue: {
    enabled: false,
    recording: { maxGiB: 20, minimumFreeGiB: 2, sessionSeconds: 300 },

  },
  schema: strictObject({
    enabled: boolean({ description: 'Enable human-session recording. Disabled starts no workers or storage.' }),
    recording: strictObject({
      maxGiB: number({ minimum: 0.1, maximum: 100000, description: 'Rolling recording budget in GiB. Checked every 15 seconds; active files can temporarily exceed it. ' }),
      minimumFreeGiB: number({ minimum: 0.1, maximum: 100000, description: 'Pause recording below this amount of available filesystem space, in GiB.' }),
      sessionSeconds: integer({ minimum: 30, maximum: 3600, description: 'Rotate video and telemetry sessions after this many seconds so completed sessions can be pruned.' }),
    }, { description: 'Bounded recording storage. ', required: ['maxGiB', 'minimumFreeGiB', 'sessionSeconds'] }),

  }, { description: 'Optional human driving recorder.', required: ['enabled', 'recording'] }),
};
