// Splits the settled results of a bulk request into the entities that worked and the ones that failed.
function splitResults(results, entityIds) {
  const succeeded = [];
  const failures = [];
  results.forEach((result, index) => {
    const entityId = entityIds[index];
    if (result.status === 'fulfilled') succeeded.push(entityId);
    else failures.push({ entityId, error: result.reason?.message || 'unknown error' });
  });
  return { succeeded, failures };
}

module.exports = { splitResults };
