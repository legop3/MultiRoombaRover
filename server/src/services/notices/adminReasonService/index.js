// Admin Reason Service
// Purpose: Remembers the reason shown to users while the server is in admin mode.
const logger = require('../../../globals/logger').child('adminReasonService');
const { createSavedNotice } = require('../savedNotice');

const notice = createSavedNotice({
  name: 'adminReason',
  label: 'Reason',
  fileName: 'admin-reason.json',
  replyKey: 'reason',
  logger,
});

module.exports = {
  getAdminReason: notice.get,
  setAdminReason: notice.set,
  clearAdminReason: notice.clear,
};
