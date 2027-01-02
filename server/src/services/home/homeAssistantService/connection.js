// Home Assistant Connection
// Purpose: Owns the one authenticated websocket to Home Assistant and reconnects it when it drops.
// Scope: Carries requests and subscriptions for other modules without knowing what they mean.
const WebSocket = require('ws');
const { createConnection, Auth, ERR_CANNOT_CONNECT, ERR_INVALID_AUTH } = require('home-assistant-js-websocket');

if (!global.WebSocket) {
  global.WebSocket = WebSocket;
}

const RECONNECT_DELAY_MS = 5000;
// Home Assistant can ban an address after repeated bad logins, so a rejected
// token is retried far more slowly than an unreachable server.
const INVALID_AUTH_DELAY_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20000;

const ERROR_TEXT = {
  [ERR_CANNOT_CONNECT]: 'Cannot reach Home Assistant at this URL',
  [ERR_INVALID_AUTH]: 'Home Assistant rejected the access token',
};

// The library rejects with numbers or { code, message } objects as well as Errors.
function toError(err) {
  if (err instanceof Error) return err;
  return new Error(ERROR_TEXT[err] || err?.error?.message || err?.message || `Home Assistant error ${err?.code ?? err}`);
}

/*
  The library never settles a subscription request whose connection drops
  before the reply, so every call needs its own deadline or callers hang.
*/
function withTimeout(promise) {
  let timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('Home Assistant did not reply in time')), REQUEST_TIMEOUT_MS);
  });
  return Promise.race([promise, deadline])
    .catch((err) => { throw toError(err); })
    .finally(() => clearTimeout(timer));
}

function createHomeAssistantConnection({ logger, onConnected, onDisconnected }) {
  let settings = { enabled: false, url: '', token: '' };
  let connection = null;
  let reconnectTimer = null;
  let lastError = null;
  // Identifies the newest connection attempt, so a slow one that finishes after
  // the settings changed is discarded.
  let attempt = 0;

  async function open() {
    if (!settings.url || !settings.token) throw new Error('Home Assistant url/token missing');
    const auth = new Auth({
      hassUrl: settings.url,
      access_token: settings.token,
      expires: Date.now() + 1000 * 60 * 60 * 24 * 365 * 10,
      refresh_token: null,
      clientId: 'multiroomba-rover',
    }, null);
    const opened = await createConnection({ auth, setupRetry: 0 });
    /*
      The library opens its own replacement socket after a drop and replays
      every subscription on it. This server reconnects by itself, so that
      second socket would deliver every button press twice. Rejecting with
      ERR_INVALID_AUTH is the one result that makes the library give up.
    */
    opened.addEventListener('disconnected', () => {
      opened.options.createSocket = () => Promise.reject(ERR_INVALID_AUTH);
    });
    return opened;
  }

  async function connect() {
    const ownAttempt = ++attempt;
    let delayMs = RECONNECT_DELAY_MS;
    try {
      const next = await open();
      if (ownAttempt !== attempt) {
        next.close();
        return;
      }
      connection = next;
      lastError = null;
      next.addEventListener('disconnected', () => {
        if (connection !== next) return;
        logger.warn('Home Assistant connection lost');
        connection = null;
        lastError = 'Connection lost; reconnecting';
        onDisconnected();
        scheduleReconnect(RECONNECT_DELAY_MS);
      });
      logger.info('Connected to Home Assistant');
      onConnected();
      return;
    } catch (err) {
      if (ownAttempt !== attempt) return;
      if (err === ERR_INVALID_AUTH) delayMs = INVALID_AUTH_DELAY_MS;
      lastError = toError(err).message;
      logger.warn('Home Assistant connection failed', lastError);
    }
    scheduleReconnect(delayMs);
  }

  function scheduleReconnect(delayMs) {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, delayMs);
  }

  // Only a change to these three values needs a new connection. Every other
  // Home Assistant setting is applied while the connection stays open.
  function configure({ enabled, url, token } = {}) {
    const next = {
      enabled: Boolean(enabled),
      url: String(url || '').trim().replace(/\/+$/, ''),
      token: String(token || '').trim(),
    };
    if (Object.keys(next).every((key) => next[key] === settings[key])) return;
    settings = next;
    attempt += 1;
    clearTimeout(reconnectTimer);
    lastError = null;
    const previous = connection;
    connection = null;
    if (previous) {
      previous.close();
      onDisconnected();
    }
    if (settings.enabled) connect();
  }

  function assertConnected() {
    if (!settings.enabled) throw new Error('Home Assistant not configured');
    if (!connection) throw new Error('Home Assistant not connected');
    return connection;
  }

  async function request(message) {
    return withTimeout(assertConnected().sendMessagePromise(message));
  }

  // Resolves to a function that ends the subscription and never throws.
  async function subscribe(message, callback) {
    const owner = assertConnected();
    const unsubscribe = await withTimeout(owner.subscribeMessage(callback, message));
    return () => {
      // A closed connection already ended its subscriptions.
      if (connection !== owner) return;
      Promise.resolve(unsubscribe()).catch((err) => {
        logger.warn('Failed to end Home Assistant subscription', toError(err).message);
      });
    };
  }

  async function callService(domain, service, serviceData = {}) {
    if (!domain || !service) throw new Error('domain and service required');
    await request({ type: 'call_service', domain: String(domain), service: String(service), service_data: serviceData });
  }

  return {
    configure,
    // For short heavy listening. Home Assistant drops clients that fall behind,
    // and that must never interrupt the main connection. The caller closes it.
    openSeparate: () => open().catch((err) => { throw toError(err); }),
    request,
    subscribe,
    callService,
    isEnabled: () => settings.enabled,
    isConnected: () => Boolean(connection),
    getError: () => lastError,
  };
}

module.exports = { createHomeAssistantConnection };
