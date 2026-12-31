// Balance Board Store
// Purpose: Loads and saves the paired board's address, its zero calibration and the weight record.
const fs = require('fs');
const logger = require('../../../globals/logger').child('balanceBoardService');
const { resolveDataPath } = require('../../../helpers/dataPaths');
const { writeJsonFile } = require('../../../helpers/jsonFile');
const { CORNER_KEYS, roundedWeight } = require('./weights');

const STORE_PATH = resolveDataPath('balance-board.json');

function emptyZeroCorners() {
  return Object.fromEntries(CORNER_KEYS.map((key) => [key, 0]));
}

function normalizeStoredCorners(value) {
  if (!value || typeof value !== 'object') return emptyZeroCorners();
  return Object.fromEntries(CORNER_KEYS.map((key) => {
    const number = Number(value[key]);
    return [key, Number.isFinite(number) ? Math.max(0, number) : 0];
  }));
}

function emptyStore() {
  return {
    address: '',
    zeroCorners: emptyZeroCorners(),
    zeroedAt: null,
    recordKg: 0,
    recordedAt: null,
  };
}

function loadStore() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
    const address = typeof parsed?.address === 'string' ? parsed.address.trim().toUpperCase() : '';
    const zeroedAt = Number.isFinite(Number(parsed?.zeroedAt)) ? Number(parsed.zeroedAt) : null;
    const recordKg = Number.isFinite(Number(parsed?.recordKg))
      ? roundedWeight(parsed.recordKg)
      : 0;
    const recordedAt = Number.isFinite(Number(parsed?.recordedAt))
      ? Number(parsed.recordedAt)
      : null;
    return {
      address,
      zeroCorners: zeroedAt ? normalizeStoredCorners(parsed.zeroCorners) : emptyZeroCorners(),
      zeroedAt,
      recordKg,
      recordedAt: recordKg > 0 ? recordedAt : null,
    };
  } catch (err) {
    if (err.code !== 'ENOENT') logger.warn('Failed to load Balance Board data', err.message);
    return emptyStore();
  }
}

function saveStore(store) {
  writeJsonFile(STORE_PATH, store);
}

module.exports = { emptyStore, loadStore, saveStore };
