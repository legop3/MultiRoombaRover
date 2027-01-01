// Object Path Helpers
// Purpose: Reads and writes nested configuration values by dotted path.
function splitPath(value) {
  return String(value || '').split('.').filter(Boolean);
}

function getAtPath(object, dottedPath) {
  return splitPath(dottedPath).reduce((value, key) => value?.[key], object);
}

function setAtPath(object, dottedPath, value) {
  const parts = splitPath(dottedPath);
  let cursor = object;
  parts.slice(0, -1).forEach((key) => {
    if (!cursor[key] || typeof cursor[key] !== 'object') cursor[key] = {};
    cursor = cursor[key];
  });
  cursor[parts.at(-1)] = value;
}

module.exports = { splitPath, getAtPath, setAtPath };
