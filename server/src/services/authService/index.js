// auth Service
// Purpose: Defines the auth Service module and the helpers/state used by this service unit.
// Scope: Keeps runtime behavior unchanged while isolating responsibilities into a clear module boundary.
const { createHash, randomBytes } = require('node:crypto');
const bcrypt = require('bcrypt');
const io = require('../../globals/io');
const logger = require('../../globals/logger').child('authService');
const { getConfigurationDatabase } = require('../../configuration');
const { clearLockdownTimer } = require('../lockdownGuard');
const { getMode, MODES } = require('../modeManager');
const { setRole } = require('../roleService');
const { getSocketIp, isLocalNetwork } = require('../../helpers/ipResolver');
const {
  canUseExternalSpectatorAccess,
  getBandwidthSavingsPolicy,
} = require('../../helpers/bandwidthSavings');
const {
  getFeatureState,
  getUserIdForSocket,
  updateFeatureState,
} = require('../identityService');

const configurationDatabase = getConfigurationDatabase();
const SPECTATOR_ACCESS_NAMESPACE = 'spectatorAccess';

function findAdmin(username) {
  return configurationDatabase.findAdministratorForAuthentication(username);
}

async function authenticate(username, password) {
  const admin = findAdmin(username);
  if (!admin) {
    throw new Error('Invalid credentials');
  }
  const ok = await bcrypt.compare(password, admin.passwordHash);
  if (!ok) {
    throw new Error('Invalid credentials');
  }
  return admin;
}

function isAdmin(socket) {
  return socket?.data?.role === 'admin' || socket?.data?.role === 'lockdown';
}

function isLockdownAdmin(socket) {
  return socket?.data?.role === 'lockdown';
}

function hasExternalSpectatorGrant(socket) {
  const userId = getUserIdForSocket(socket);
  if (!userId) return false;
  const state = getFeatureState(userId, SPECTATOR_ACCESS_NAMESPACE, {});
  /*
    The identity database already owns per-user feature state. Keeping the grant
    as a tiny namespaced boolean avoids a new table and lets the existing admin
    database editor grant/revoke external spectator access immediately.
  */
  return Boolean(state?.external);
}

function canBecomeSpectator(socket) {
  const ip = getSocketIp(socket);
  const local = isLocalNetwork(ip);
  return canUseExternalSpectatorAccess({
    isLocal: local,
    isAdmin: isAdmin(socket),
    isVerified: Boolean(socket?.data?.isVerified),
    hasGrant: hasExternalSpectatorGrant(socket),
  });
}

function externalSpectatorAccessError() {
  const mode = getBandwidthSavingsPolicy().externalSpectatorAccess;
  if (mode === 'verifiedOnly') {
    return 'External spectator access requires a verified identity.';
  }
  if (mode === 'admin') {
    return 'External spectator access requires admin approval for this identity.';
  }
  return 'External spectator access is disabled.';
}

function grantExternalSpectatorAccessAfterAdminLogin(socket) {
  const policy = getBandwidthSavingsPolicy();
  if (policy.externalSpectatorAccess !== 'admin') {
    return false;
  }
  const ip = getSocketIp(socket);
  if (isLocalNetwork(ip)) {
    return false;
  }
  const userId = getUserIdForSocket(socket);
  if (!userId) {
    /*
      Sockets are normally identified on connection before login, but keeping a
      guard here makes the admin grant fail closed instead of writing an orphan
      feature-state row if identity setup changes later.
    */
    logger.warn('External spectator grant skipped because socket has no identity', { socketId: socket?.id });
    return false;
  }
  updateFeatureState(
    userId,
    SPECTATOR_ACCESS_NAMESPACE,
    (current) => ({
      /*
        Preserve any future spectatorAccess settings beside `external`. The
        login flow is only approving this identity for external spectating, not
        resetting the whole namespace back to a one-field object.
      */
      ...(current || {}),
      external: true,
      grantedByAdminLoginAt: Date.now(),
      grantedByAdminUsername: socket?.data?.user?.username || null,
    }),
    {},
  );
  logger.info('External spectator access granted after admin login', {
    socketId: socket.id,
    userId,
    username: socket?.data?.user?.username || null,
  });
  return true;
}

const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex');
}

function endSession(socket) {
  clearTimeout(socket.data.adminSession?.timer);
  delete socket.data.adminSession;
  delete socket.data.adminPasswordConfirmedAt;
  delete socket.data.user;
  if (isAdmin(socket)) {
    setRole(socket, 'user');
    socket.emit('auth:role', { role: 'user' });
  }
}

function revokeBrowserSession(hash) {
  configurationDatabase.revokeAdminSession(hash);
  for (const peer of io.sockets.sockets.values()) {
    if (peer.data.adminSession?.hash === hash) endSession(peer);
  }
}

function refreshAdministratorSockets(id, admin = null) {
  for (const peer of io.sockets.sockets.values()) {
    const session = peer.data.adminSession;
    if (session?.administratorId !== Number(id)) continue;
    if (!admin || (getMode() === MODES.LOCKDOWN && admin.role !== 'lockdown')) {
      endSession(peer);
    } else {
      peer.data.user = { username: admin.username, discordId: admin.discordId };
      if (isAdmin(peer)) setRole(peer, admin.role);
    }
  }
}

function attachSession(socket, admin, hash, expiresAt) {
  const session = { hash, administratorId: admin.id };
  socket.data.adminSession = session;
  socket.data.user = { username: admin.username, discordId: admin.discordId };
  if (!hash) return;
  function scheduleExpiry() {
    const remaining = expiresAt - Date.now();
    if (remaining <= 0) return endSession(socket);
    // Node timers accept at most a signed 32-bit millisecond delay.
    session.timer = setTimeout(scheduleExpiry, Math.min(remaining, 0x7fffffff)).unref();
  }
  scheduleExpiry();
}

io.on('connection', (socket) => {
  const requestedRole = socket.handshake?.auth?.role || socket.handshake?.query?.role;
  /*
    Role is assigned before the browser's full identity heartbeat has completed.
    For admin-gated external spectators, fail closed here; the spectator page can
    identify the socket and then retry session:setRole once the grant exists.
  */
  const savedToken = socket.handshake.auth?.adminSessionToken;
  const hash = typeof savedToken === 'string' && /^[a-f0-9]{64}$/.test(savedToken) ? tokenHash(savedToken) : null;
  const savedAdmin = hash && configurationDatabase.findAdminSession(hash);
  let initialRole = requestedRole === 'spectator' && canBecomeSpectator(socket) ? 'spectator' : 'user';
  if (savedAdmin && (getMode() !== MODES.LOCKDOWN || savedAdmin.role === 'lockdown')) {
    attachSession(socket, savedAdmin, hash, savedAdmin.expiresAt);
    initialRole = requestedRole === 'spectator' ? 'spectator' : savedAdmin.role;
    clearLockdownTimer(socket);
  }
  setRole(socket, initialRole);
  logger.info('Socket connected with role', socket.id, initialRole);
  socket.emit('auth:role', { role: initialRole });
  socket.on('auth:login', async ({ username, password, remember }, cb = () => {}) => {
    try {
      const admin = await authenticate(username, password);
      if (getMode() === MODES.LOCKDOWN && admin.role !== 'lockdown') {
        throw new Error('Lockdown admins only');
      }
      // Account edits can commit while bcrypt is verifying the old password.
      const current = findAdmin(username);
      if (!current || current.id !== admin.id || current.passwordHash !== admin.passwordHash
          || current.role !== admin.role || !socket.connected) throw new Error('Sign in again');
      let token;
      let hash;
      let expiresAt;
      if (remember === true) {
        token = randomBytes(32).toString('hex');
        hash = tokenHash(token);
        expiresAt = Date.now() + SESSION_DURATION_MS;
        configurationDatabase.createAdminSession(hash, admin.id, expiresAt);
      }
      if (socket.data.adminSession?.hash) revokeBrowserSession(socket.data.adminSession.hash);
      attachSession(socket, current, hash, expiresAt);
      const role = admin.role;
      // A successful login is also recent proof of the account password. The
      // admin service expires this timestamp before allowing sensitive writes.
      socket.data.adminPasswordConfirmedAt = Date.now();
      setRole(socket, role);
      /*
        In admin-gated external spectator mode, logging in from /spectate is the
        approval action for this browser identity. Persist the grant before the
        client retries switching back to spectator, otherwise the user would
        lose the admin bypass and immediately fall back into the gate.
      */
      grantExternalSpectatorAccessAfterAdminLogin(socket);
      socket.emit('auth:role', { role });
      clearLockdownTimer(socket);
      logger.info('Login success', socket.id, role);
      cb({ success: true, role: socket.data.role, adminSessionToken: token });
    } catch (err) {
      logger.warn('Login failed', socket.id, err.message);
      cb({ success: false, error: err.message });
    }
  });

  socket.once('disconnect', () => clearTimeout(socket.data.adminSession?.timer));
  socket.on('auth:logout', (_payload, cb = () => {}) => {
    if (socket.data.adminSession?.hash) revokeBrowserSession(socket.data.adminSession.hash);
    else endSession(socket);
    cb({ success: true });
  });

  function handleRoleChange({ role } = {}, cb = () => {}) {
    if (role === 'spectator' || role === 'user') {
      if (role === 'spectator' && !canBecomeSpectator(socket)) {
        const error = externalSpectatorAccessError();
        logger.info('Spectator role denied by bandwidth policy', socket.id, { error });
        cb({ error });
        return;
      }
      setRole(socket, role);
      socket.emit('auth:role', { role });
      logger.info('Role changed via client request', socket.id, role);
      cb({ success: true, role });
    } else {
      cb({ error: 'Invalid role' });
    }
  }

  socket.on('role:set', handleRoleChange);
  socket.on('session:setRole', handleRoleChange);
});

module.exports = {
  refreshAdministratorSockets,
  isAdmin,
  isLockdownAdmin,
  authenticate,
  canBecomeSpectator,
};
