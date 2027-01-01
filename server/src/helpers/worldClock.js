// World Clock
// Purpose: Builds the time-status lines shown by both the Discord and web chat commands.
const ZONES = [
  ['UTC', 'UTC'],
  ['US Pacific', 'America/Los_Angeles'],
  ['US Mountain', 'America/Denver'],
  ['US Central', 'America/Chicago'],
  ['US Eastern', 'America/New_York'],
  ['Europe London', 'Europe/London'],
  ['Europe Berlin', 'Europe/Berlin'],
  ['Asia Kolkata', 'Asia/Kolkata'],
  ['Asia Shanghai', 'Asia/Shanghai'],
  ['Asia Tokyo', 'Asia/Tokyo'],
  ['Australia Sydney', 'Australia/Sydney'],
  ['New Zealand Auckland', 'Pacific/Auckland'],
];

function formatTimeInZone(date, timeZone) {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone, hour: '2-digit', minute: '2-digit', hour12: false }).format(date);
  } catch {
    return 'n/a';
  }
}

function buildWorldClock(config) {
  const serverTimezone = config.timezone || config.server?.timezone || process.env.TZ || 'America/New_York';
  const now = new Date();
  const isServerZone = (zone) => zone.toLowerCase() === String(serverTimezone).toLowerCase();
  const zones = ZONES.some(([, zone]) => isServerZone(zone)) ? ZONES : [...ZONES, ['Server Local', serverTimezone]];
  const lines = zones.map(([label, zone]) => (
    `${label} - ${formatTimeInZone(now, zone)}${isServerZone(zone) ? ' **(server local timezone)**' : ''}`
  ));
  return { serverTimezone, lines };
}

module.exports = { buildWorldClock };
