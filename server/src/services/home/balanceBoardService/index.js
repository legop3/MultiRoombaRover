// Balance Board Service
// Purpose: Exposes one Wii Balance Board as a self-pairing Bluetooth scale.
// Scope: Stores pairing and admin zero calibration, then publishes status plus live four-corner weight.
const { execFile } = require('child_process');
const { promisify } = require('util');
const EventEmitter = require('events');
const io = require('../../../globals/io');
const logger = require('../../../globals/logger').child('balanceBoardService');
const { loadConfig, registerConfigurationHandler } = require('../../../configuration');
const { isAdmin } = require('../../access/roleService');
const { sendAlert } = require('../../notices/alertService');
const { createBalanceBoardHardware } = require('./hardware');
const { emptyStore, loadStore, saveStore } = require('./store');
const { roundedWeight, cornerWeightsKg, subtractZero, totalCornerWeight } = require('./weights');
const { createZeroCalibration } = require('./zeroCalibration');

const events = new EventEmitter();
let rawConfig = loadConfig().balanceBoard || {};
let enabled = Boolean(rawConfig.enabled);
const FRAME_ROOM = 'balance-board-viewers';
const RECORD_PERSIST_DELAY_MS = 1000;
const execFileAsync = promisify(execFile);
const ALERT_COLOR = '#38bdf8';

let store = enabled ? loadStore() : emptyStore();
let hardware = null;
let [status, detail] = openingState();
let connected = false;
let batteryPercent = null;
let latestFrame = null;
let latestRawCorners = null;
let latestRawFrameAt = 0;
let recordPersistTimer = null;
let previousWorkerState = '';
let lastAlertKey = '';
let unpairing = false;

const zeroCalibration = createZeroCalibration({
  // Null once live data stops, so a calibration never averages a frozen reading.
  readCorners: () => (connected && latestRawCorners ? { corners: latestRawCorners, at: latestRawFrameAt } : null),
  onProgress: publishState,
  onFailed: (error) => sendRawAlert('zero-failed', error),
  onFinished: (zeroCorners) => {
    store.zeroCorners = zeroCorners;
    store.zeroedAt = Date.now();
    // A new zero changes the meaning of every adjusted weight, so an old record
    // cannot be compared with measurements under the new baseline.
    clearRecord();
    saveStore(store);
    sendRawAlert('zeroed');
  },
});

// Calibration progress and status belong in the ordinary session payload because
// they change rarely. Live 20 Hz weights remain in their dedicated room and never
// trigger a full-session broadcast.
function publishState() {
  events.emit('change', { state: getState() });
}

function clearRecord() {
  clearRecordPersistTimer();
  store.recordKg = 0;
  store.recordedAt = null;
}

// The zero baseline and record belong to one physical board and whatever permanent
// platform/load was present when an admin calibrated it, so they never carry over
// to a different Bluetooth identity.
function setBoardAddress(address) {
  clearRecordPersistTimer();
  store = { ...emptyStore(), address };
  saveStore(store);
}

function forgetLiveData() {
  connected = false;
  latestFrame = null;
  latestRawCorners = null;
  latestRawFrameAt = 0;
}

function openingState() {
  if (!enabled) return ['disabled', 'Balance Board support is disabled.'];
  return store.address
    ? ['waiting', 'Press the front power button.']
    : ['starting', 'Starting Bluetooth discovery.'];
}

function sendRawAlert(state, message = '') {
  const rawMessage = message ? `${state}: ${message}` : state;
  if (rawMessage === lastAlertKey) return;
  lastAlertKey = rawMessage;
  sendAlert({ color: ALERT_COLOR, title: 'Balance Board', message: rawMessage });
}

function sendStatusAlert(workerState, message = '') {
  const shouldAlert =
    workerState === 'connected' ||
    workerState === 'sleeping' ||
    workerState === 'connection-failed' ||
    workerState === 'error' ||
    (workerState === 'waiting' && previousWorkerState === 'connected');

  previousWorkerState = workerState;
  if (!shouldAlert) return;

  // Keep the alert at the same system-level boundary as the worker protocol:
  // state first, followed by its exact detail when one exists. The service does
  // not reinterpret failures as friendlier product copy, but still collapses
  // identical retries so a failing reconnect cannot flood the activity feed.
  sendRawAlert(workerState, message);
}

function getState() {
  return {
    enabled,
    paired: Boolean(store.address) || Boolean(rawConfig.simulate),
    address: store.address || (rawConfig.simulate ? 'SIMULATED' : null),
    connected,
    status,
    detail,
    batteryPercent,
    recordKg: store.recordKg,
    recordedAt: store.recordedAt,
    calibration: {
      calibrated: Boolean(store.zeroedAt),
      zeroedAt: store.zeroedAt,
      ...zeroCalibration.progress,
    },
  };
}

function clearRecordPersistTimer() {
  if (!recordPersistTimer) return;
  clearTimeout(recordPersistTimer);
  recordPersistTimer = null;
}

function scheduleRecordPersistence() {
  clearRecordPersistTimer();

  // A person driving onto the board produces many successively larger frames.
  // Waiting until the maximum has stopped changing prevents a synchronous JSON
  // rewrite for every 20 Hz sensor frame while still saving a settled record
  // promptly enough to survive an ordinary service restart.
  recordPersistTimer = setTimeout(() => {
    recordPersistTimer = null;
    saveStore(store);
  }, RECORD_PERSIST_DELAY_MS);
  recordPersistTimer.unref?.();
}

function publishLatestFrame() {
  if (!latestFrame) return;
  io.to(FRAME_ROOM).emit('balanceBoard:frame', latestFrame);
}

function resetWeightRecord() {
  clearRecordPersistTimer();

  // Reset means "start measuring the record from now." If the board currently
  // has a load, that current measurement is the first candidate in the new
  // period. Saving it immediately avoids briefly showing zero before the next
  // live frame restores the same weight as the record.
  const currentWeight = connected && latestFrame ? roundedWeight(latestFrame.totalKg) : 0;
  store.recordKg = currentWeight;
  store.recordedAt = currentWeight > 0 ? Date.now() : null;
  saveStore(store);

  if (latestFrame) {
    latestFrame = {
      ...latestFrame,
      recordKg: store.recordKg,
      recordedAt: store.recordedAt,
    };
    publishLatestFrame();
  }
  publishState();
  sendRawAlert('record-reset');
}

function updateStatus(nextStatus, nextDetail) {
  const normalizedStatus = String(nextStatus || 'unknown');
  const normalizedDetail = String(nextDetail || '');
  if (status === normalizedStatus && detail === normalizedDetail) return;
  status = normalizedStatus;
  detail = normalizedDetail;
  publishState();
}

function processFrame(message = {}) {
  const rawCorners = cornerWeightsKg(message.corners);
  latestRawCorners = rawCorners;
  latestRawFrameAt = Date.now();
  if (Number.isFinite(Number(message.batteryPercent))) {
    batteryPercent = Math.max(0, Math.min(100, Number(message.batteryPercent)));
  }

  connected = true;
  updateStatus('connected', 'Live weight is updating.');
  const adjustedCorners = subtractZero(rawCorners, store.zeroedAt ? store.zeroCorners : null);
  const totalKg = totalCornerWeight(adjustedCorners);
  if (totalKg > store.recordKg) {
    // Store only adjusted weight so the displayed record uses the same admin
    // zero baseline as the live total and all four corner readings.
    store.recordKg = totalKg;
    store.recordedAt = Date.now();
    scheduleRecordPersistence();
  }
  latestFrame = {
    totalKg,
    corners: adjustedCorners,
    batteryPercent,
    recordKg: store.recordKg,
    recordedAt: store.recordedAt,
  };
  publishLatestFrame();
}

function handleWorkerMessage(message = {}) {
  if (message.type === 'frame') {
    processFrame(message);
    return;
  }

  if (message.type === 'paired') {
    const address = typeof message.address === 'string' ? message.address.trim().toUpperCase() : '';
    if (address && address !== store.address) setBoardAddress(address);
    hardware?.setAddress(address);
    sendRawAlert('paired');
    updateStatus('connecting', 'Paired. Connecting to the board now.');
    return;
  }

  if (message.type !== 'status') return;
  const workerState = String(message.state || 'unknown');
  sendStatusAlert(workerState, message.error || '');
  if (workerState === 'commissioning') {
    updateStatus('starting', 'Starting Bluetooth discovery.');
  } else if (workerState === 'discovering') {
    updateStatus('waiting-for-sync', 'Press the red Sync button underneath the board.');
  } else if (workerState === 'device-detected') {
    // Preserve the worker's exact identification stage instead of leaving the
    // panel apparently unchanged when an adapter sees only the board's address.
    // This is intentionally not a feed alert because ambient unresolved devices
    // can appear during commissioning and the state is already visible locally.
    updateStatus(
      'identifying',
      message.error || 'Bluetooth device detected; checking whether it is the Balance Board.',
    );
  } else if (workerState === 'pairing') {
    updateStatus('pairing', 'Board found. Pairing now.');
  } else if (workerState === 'connected') {
    connected = true;
    updateStatus('connected', 'Connected. Waiting for live weight data.');
  } else if (workerState === 'link-detected') {
    connected = false;
    // The native bridge can now distinguish which half of the board's HID
    // connection reached the server. Preserve that diagnostic until both
    // channels arrive; the generic text remains for the outbound Sync flow.
    updateStatus('connecting', message.error || 'Board responded. Reading its sensor calibration.');
  } else if (workerState === 'connection-failed') {
    forgetLiveData();
    zeroCalibration.abort('Board disconnected during calibration.');
    updateStatus('connection-failed', message.error || 'The direct Balance Board connection failed.');
  } else if (workerState === 'sleeping') {
    forgetLiveData();
    zeroCalibration.abort('Board slept during calibration.');
    updateStatus('sleeping', message.error || 'Board is asleep. Press the front power button to wake it.');
  } else if (workerState === 'waiting') {
    forgetLiveData();
    zeroCalibration.abort('Board disconnected during calibration.');
    updateStatus('waiting', message.error || 'Press the front power button. The server will keep trying to connect.');
  } else if (workerState === 'error') {
    forgetLiveData();
    zeroCalibration.abort('Worker stopped during calibration.');
    updateStatus('error', message.error || 'The Balance Board worker stopped.');
  }
}

async function unpair() {
  if (unpairing) throw new Error('The Balance Board is already being unpaired');
  unpairing = true;
  try {
    const bluetoothWarning = store.address ? await removeBluetoothBond(store.address) : '';
    setBoardAddress('');
    zeroCalibration.reset();
    forgetLiveData();
    batteryPercent = null;
    previousWorkerState = '';
    hardware?.setAddress('');
    hardware?.restart();
    updateStatus('starting', 'Starting Bluetooth discovery.');
    sendRawAlert('unpaired');
    return { warning: bluetoothWarning || null };
  } finally {
    unpairing = false;
  }
}

// A complete forget removes both sources of remembered identity. If only the
// saved address or only the BlueZ bond were removed, the next red-Sync attempt
// could inherit half of the previous relationship.
async function removeBluetoothBond(address) {
  try {
    await execFileAsync('bluetoothctl', ['remove', address], { timeout: 10000 });
    return '';
  } catch (err) {
    const warning = String(err?.stderr || err?.message || 'BlueZ did not remove the bond').trim();
    logger.warn('Balance Board BlueZ bond removal failed', warning);
    return warning;
  }
}

io.on('connection', (socket) => {
  const onAdminRequest = (event, action) => socket.on(event, async (_payload, cb = () => {}) => {
    if (!enabled) return cb({ error: 'Balance Board is disabled' });
    if (!isAdmin(socket)) return cb({ error: 'Admin access required' });
    try {
      return cb({ success: true, ...(await action()) });
    } catch (err) {
      logger.warn('Balance Board request failed', { event, error: err.message });
      return cb({ error: err.message || 'The Balance Board request failed' });
    }
  });

  socket.on('balanceBoard:subscribe', (_payload = {}, cb = () => {}) => {
    if (!enabled) return cb({ error: 'Balance Board is disabled' });
    socket.join(FRAME_ROOM);
    if (latestFrame) socket.emit('balanceBoard:frame', latestFrame);
    cb({ success: true });
  });
  socket.on('balanceBoard:unsubscribe', () => socket.leave(FRAME_ROOM));
  onAdminRequest('balanceBoard:zero', zeroCalibration.start);
  onAdminRequest('balanceBoard:resetRecord', resetWeightRecord);
  onAdminRequest('balanceBoard:unpair', unpair);
});

function startHardware() {
  hardware = createBalanceBoardHardware({
    logger,
    address: store.address,
    simulate: Boolean(rawConfig.simulate || process.env.BALANCE_BOARD_SIMULATE),
  });
  hardware.events.on('message', handleWorkerMessage);
  hardware.start();
}

if (enabled) {
  startHardware();
} else {
  logger.info('Balance Board disabled by config');
}

registerConfigurationHandler('balanceBoard', (nextConfig = {}) => {
  const wasEnabled = enabled;
  hardware?.stop();
  hardware = null;
  zeroCalibration.reset();
  rawConfig = nextConfig;
  enabled = Boolean(rawConfig.enabled);
  if (!wasEnabled && enabled) store = loadStore();
  forgetLiveData();
  batteryPercent = null;
  [status, detail] = openingState();
  if (enabled) startHardware();
  publishState();
});

function installShutdownHooks() {
  const shutdown = () => {
    zeroCalibration.reset();
    // A record may still be inside the short debounce window when the process
    // receives a normal shutdown signal. Flush that newest maximum before the
    // hardware worker stops so a clean restart cannot lose it.
    if (recordPersistTimer) {
      clearRecordPersistTimer();
      saveStore(store);
    }
    hardware?.stop();
  };
  process.once('exit', shutdown);
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

installShutdownHooks();

module.exports = {
  getState,
  balanceBoardEvents: events,
};
