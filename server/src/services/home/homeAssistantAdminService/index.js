// Home Assistant Administration Service
// Purpose: Supplies the Home Assistant settings page with live status, entity choices, and button detection.
// Scope: Read-only helpers; saving stays with the ordinary administrative configuration service.
const io = require('../../../globals/io');
const logger = require('../../../globals/logger').child('homeAssistantAdminService');
const { requireLockdownAdministrator } = require('../../admin/adminConfigurationService');
const ha = require('../homeAssistantService');
const publisher = require('../homeAssistantPublisherService');
const { startButtonFinder } = require('./buttonFinder');

const LISTEN_DURATION_MS = 60000;
const connection = ha.homeAssistantConnection;

function getStatus() {
  return {
    enabled: ha.enabled,
    connected: ha.isConnected(),
    error: ha.getConnectionError(),
    buttons: ha.getButtonStatus(),
    published: publisher.getStatus(),
  };
}

async function getCatalog() {
  const states = await connection.request({ type: 'get_states' });
  return {
    entities: states
      .map(({ entity_id: id, attributes }) => ({ id, name: attributes.friendly_name || id }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
}

io.on('connection', (socket) => {
  let finder = null;

  function endListening() {
    clearTimeout(finder?.timer);
    finder?.connection?.close();
    finder = null;
  }

  async function startListening() {
    endListening();
    const own = { connection: null, timer: null };
    finder = own;
    try {
      own.connection = await connection.openSeparate();
      // The page may have closed while Home Assistant was still answering.
      if (finder !== own) {
        own.connection.close();
        throw new Error('Listening stopped');
      }
      own.connection.addEventListener('disconnected', () => {
        if (finder !== own) return;
        endListening();
        socket.emit('homeAssistantAdmin:listeningFailed', { error: 'Home Assistant closed the connection. Try listening again.' });
      });
      await startButtonFinder(own.connection, (press) => {
        if (finder === own) socket.emit('homeAssistantAdmin:press', press);
      });
      if (finder !== own) throw new Error('Listening stopped');
      own.timer = setTimeout(endListening, LISTEN_DURATION_MS);
      return { durationMs: LISTEN_DURATION_MS };
    } catch (err) {
      if (finder === own) endListening();
      throw err;
    }
  }

  const handlers = {
    'homeAssistantAdmin:status': () => getStatus(),
    'homeAssistantAdmin:catalog': getCatalog,
    'homeAssistantAdmin:listen': startListening,
    'homeAssistantAdmin:stopListening': endListening,
  };
  Object.entries(handlers).forEach(([eventName, handler]) => {
    socket.on(eventName, async (payload, cb = () => {}) => {
      try {
        requireLockdownAdministrator(socket);
        cb({ success: true, ...await handler() });
      } catch (err) {
        logger.warn('Home Assistant administration request failed', { eventName, error: err.message });
        cb({ error: err.message });
      }
    });
  });
  socket.once('disconnect', endListening);
});
