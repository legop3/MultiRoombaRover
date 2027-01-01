// Identity Signals
// Purpose: Normalizes, validates and generates the values used to recognize a user.
// Scope: Pure value rules only; matching signals to stored users belongs to users.js.
const crypto = require('crypto');

const COOKIE_USER_ID_RE = /^cu_[a-f0-9]{32}$/;
const FINGERPRINT_ID_RE = /^tm_[a-z0-9_-]{8,256}$/;

function sanitizeNickname(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  return trimmed.replace(/\*/g, 'nope').slice(0, 32);
}

function normalizeCookieUserId(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  return raw.toLowerCase();
}

function isValidCookieUserId(value) {
  return COOKIE_USER_ID_RE.test(normalizeCookieUserId(value));
}

function generateCookieUserId() {
  return `cu_${crypto.randomBytes(16).toString('hex')}`;
}

function normalizeFingerprintId(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return '';
  return raw.toLowerCase();
}

function isValidFingerprintId(value) {
  return FINGERPRINT_ID_RE.test(normalizeFingerprintId(value));
}

function generateUserId() {
  return `usr_${crypto.randomBytes(16).toString('hex')}`;
}

module.exports = {
  sanitizeNickname,
  normalizeCookieUserId,
  isValidCookieUserId,
  generateCookieUserId,
  normalizeFingerprintId,
  isValidFingerprintId,
  generateUserId,
};
