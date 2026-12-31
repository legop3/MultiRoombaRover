// Room hardware is off limits to the overseer whenever it is off limits to ordinary users.
function siteModeBlock({ mode } = {}) {
  if (mode !== 'admin' && mode !== 'lockdown') return null;
  return { available: false, reason: `policy_lock:site_mode_${mode}` };
}

module.exports = { siteModeBlock };
