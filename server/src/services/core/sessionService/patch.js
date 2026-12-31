// Both inputs are detached JSON snapshots, so comparing by value also catches
// services that mutate their public state in place between notifications.
function createSessionPatch(previous, next) {
  const operations = [];

  function visit(before, after, path) {
    if (before === after) return;
    if (Array.isArray(before) && Array.isArray(after)) {
      // Index patches stay small for a single rover update. Send a whole list
      // when membership changes so index paths always describe the same rover.
      if (before.length === after.length &&
          (path !== '/roster' || after.every((entry, index) => entry.id === before[index].id))) {
        after.forEach((value, index) => visit(before[index], value, path + '/' + index));
        return;
      }
    } else if (before && after && typeof before === 'object' && typeof after === 'object' &&
               !Array.isArray(before) && !Array.isArray(after)) {
      const childPath = (key) => path + '/' + key.replaceAll('~', '~0').replaceAll('/', '~1');
      for (const key of Object.keys(before)) {
        if (!Object.hasOwn(after, key)) operations.push({ op: 'remove', path: childPath(key) });
      }
      for (const key of Object.keys(after)) {
        if (Object.hasOwn(before, key)) visit(before[key], after[key], childPath(key));
        else operations.push({ op: 'add', path: childPath(key), value: after[key] });
      }
      return;
    }
    operations.push({ op: 'replace', path, value: after });
  }

  visit(previous, next, '');
  return operations;
}

module.exports = { createSessionPatch };
