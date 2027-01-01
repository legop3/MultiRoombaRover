// Global Objective Service
// Purpose: Remembers the shared objective shown to everyone on the site.
const logger = require('../../../globals/logger').child('globalObjectiveService');
const { createSavedNotice } = require('../savedNotice');

const notice = createSavedNotice({
  name: 'globalObjective',
  label: 'Goal',
  fileName: 'global-objective.json',
  replyKey: 'goal',
  logger,
});

module.exports = {
  getGlobalObjective: notice.get,
  setGlobalObjective: notice.set,
  clearGlobalObjective: notice.clear,
};
