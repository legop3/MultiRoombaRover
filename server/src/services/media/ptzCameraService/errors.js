function getErrorMessage(err) {
  return err?.message || String(err || 'unknown error');
}

module.exports = { getErrorMessage };
