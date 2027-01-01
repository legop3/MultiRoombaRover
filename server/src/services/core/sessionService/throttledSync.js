// Limits how often a frequent, low-importance change may resync every browser.
function createThrottledSync({ cooldownMs, sync }) {
  let lastSyncAt = 0;
  let timer = null;

  function run() {
    lastSyncAt = Date.now();
    timer = null;
    sync();
  }

  return {
    request() {
      // A pending sync will already carry this change.
      if (timer) return;
      const remaining = cooldownMs - (Date.now() - lastSyncAt);
      if (remaining <= 0) run();
      else timer = setTimeout(run, remaining);
    },
    // Called when something else is about to sync everyone anyway.
    cancel() {
      clearTimeout(timer);
      timer = null;
    },
  };
}

module.exports = { createThrottledSync };
