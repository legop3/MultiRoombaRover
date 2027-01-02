// Socket Library Helper
// Purpose: Builds and exports the browser Socket.IO client with shared defaults. Scope: Centralizes connection URL/options so all modules use consistent socket behavior.
import { bindNetworkTelemetry, networkPage } from '../../features/video/networkTelemetry.js';
import { io } from 'socket.io-client';
import { getBrowserFingerprintId } from '../../features/session/browserFingerprint.js';
import { loadSettings } from '../settings/persistence.js';

const configured = import.meta.env.VITE_ROVERD_URL?.trim();
const resolvedUrl = configured && configured.length > 0 ? configured : window.location.origin;
console.info('[socket] connecting to', resolvedUrl);
const settings = loadSettings();
const transportPref = settings?.page?.connectionTransport || 'websocket';
const transports = transportPref === 'polling' ? ['polling'] : ['websocket', 'polling'];

function getIdentitySurface() {
  /*
    Duplicate-driver protection is connection-specific, so the route must be
    known during the handshake rather than waiting for a React route component
    to mount. The main driver and dedicated PTZ controller are the two active
    control surfaces; every other route is passive identity-wise.
  */
  return window.location.pathname === '/'
    ? 'driver'
    : window.location.pathname === '/ptz' ? 'ptz' : 'passive';
}

export function readAdminSessionToken() {
  try {
    return window.localStorage.getItem('adminSessionToken');
  } catch {
    return null;
  }
}

export function saveAdminSessionToken(token) {
  try {
    if (token) window.localStorage.setItem('adminSessionToken', token);
    else window.localStorage.removeItem('adminSessionToken');
  } catch {
    console.warn('Browser storage is unavailable for the admin session');
  }
}

async function buildSocketIdentity() {
  /*
    Socket.IO invokes this auth callback again for every reconnection. Reading
    persistence here, instead of reusing the module-level settings snapshot,
    ensures that nickname, preferences, imported settings, and a server-issued
    identity key are current whenever a new socket is accepted.
  */
  const currentSettings = loadSettings();
  const fingerprintId = await getBrowserFingerprintId();
  return {
    networkPage,
    adminSessionToken: readAdminSessionToken(),
    cookieUserId: String(currentSettings?.identity?.cookieUserId || '').trim(),
    fingerprintId,
    nickname: String(currentSettings?.profile?.nickname || '').trim(),
    // Signed percentages are harmless browser preferences. The server resolves
    // identity first, then enforces permission and range before rover output.
    overseerEnabled: Boolean(currentSettings?.overseerPreference?.enabled),
    identitySurface: getIdentitySurface(),
    role: window.location.pathname === '/mic' ? 'spectator' : 'user',
    operatingMode: window.location.pathname === '/ptz' ? 'ptz' : 'rover',
  };
}

export const socket = io(resolvedUrl, {
  // The server draws replay sidebars with this page, which must not count as a visitor.
  autoConnect: window.location.pathname !== '/replay-sidebar.html',
  transports,
  timeout: 15000,
  /*
    The callback form lets the existing asynchronous fingerprint finish before
    Socket.IO sends its namespace CONNECT packet. Server connection middleware
    can therefore attach the canonical identity before any feature service sees
    the socket, eliminating the previous connected-but-unidentified window.
  */
  auth: (callback) => {
    buildSocketIdentity().then(callback);
  },
});
bindNetworkTelemetry(socket);
socket.on('connect_error', (err) => console.error('connect_error', err.code, err.message, err.data));
