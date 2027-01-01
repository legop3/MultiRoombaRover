// Sleep Helper
// Purpose: Promise-based delay shared by services that pace hardware or effects.
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

module.exports = { sleep };
