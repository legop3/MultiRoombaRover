// Relay rover-reported help transitions to the roster, locator horn, and alerts.
const roverManager = require('../roverManager');
const { issueCommand } = require('../commandService');
const { sendAlert } = require('../../notices/alertService');
const { publishEvent } = require('../../core/eventBus');
const { createHelpHornNotifier } = require('./hornNotifier');
const logger = require('../../../globals/logger').child('roverHelpService');

const HELP_ALERT_COLOR = '#ef4444';

const hornNotifier = createHelpHornNotifier({
  getRover: (roverId) => roverManager.rovers.get(String(roverId)),
  issueCommand,
  logger,
});

roverManager.managerEvents.on('state', ({ roverId, state, record }) => {
  if (typeof state.help?.needed !== 'boolean' || typeof state.help.reason !== 'string') return;
  const { needed, reason } = state.help;
  if (!roverManager.setNeedsHelp(roverId, needed)) return;
  if (needed) {
    hornNotifier.start(roverId);
    sendAlert({
      color: HELP_ALERT_COLOR,
      title: 'Rover Needs Help',
      message: `${record.meta?.name || roverId}: ${reason}.`,
    });
    // Discord owns presentation of this event. The UI intentionally receives
    // only the roster boolean, keeping every HELP overlay free of reason text.
    publishEvent({
      source: 'roverHelpService',
      type: 'rover.helpNeeded',
      payload: { roverId, roverName: record.meta?.name || roverId, reason },
    });
  } else {
    hornNotifier.stop(roverId);
    publishEvent({
      source: 'roverHelpService',
      type: 'rover.helpCleared',
      payload: { roverId, roverName: record.meta?.name || roverId },
    });
  }
});

roverManager.managerEvents.on('rover', ({ roverId, action }) => {
  if (action === 'removed') hornNotifier.stop(roverId);
});
