// JSON File Helpers
// Purpose: Saves small state files without ever leaving a half-written file behind.
const fs = require('fs');
const path = require('path');

function writeJsonFile(filePath, value, { mode } = {}) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  // Writing beside the target and renaming means a crash or power loss keeps
  // the previous complete file instead of truncating it.
  const temporaryPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temporaryPath, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode });
    fs.renameSync(temporaryPath, filePath);
  } finally {
    fs.rmSync(temporaryPath, { force: true });
  }
}

module.exports = { writeJsonFile };
