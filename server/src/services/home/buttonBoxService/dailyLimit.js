// Button Box Daily Limit
// Purpose: Derives how many presses per day count toward a daily-limited reward.
function getDailyLimit(button) {
  if (button?.dailyLimited !== true) return null;
  // Ceil lets a reward complete in five daily windows even when its goal is not
  // evenly divisible by five. The minimum of one keeps tiny goals usable.
  const goal = Number.isFinite(button?.goal) ? Math.max(1, Math.floor(button.goal)) : 1;
  return Math.max(1, Math.ceil(goal / 5));
}

module.exports = { getDailyLimit };
