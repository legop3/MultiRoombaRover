// Container Lifecycle Client
// Purpose: Sends fixed lifecycle requests from the application to the private controller socket.
// Scope: This client can request a tag; the controller owns the repository, container, and Docker arguments.
const http = require('http');

const LIFECYCLE_SOCKET_PATH = process.env.MULTIROVER_LIFECYCLE_SOCKET || '/run/multirover/lifecycle.sock';
const REQUEST_TIMEOUT_MS = 5000;

function requestLifecycleController({ method = 'GET', path }) {
  return new Promise((resolve, reject) => {
    const request = http.request({
      socketPath: LIFECYCLE_SOCKET_PATH,
      method,
      path,
      headers: { Accept: 'application/json' },
    }, (response) => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        // Controller responses contain only a small status document. Keeping a
        // hard bound prevents a broken peer from growing application memory.
        body += chunk;
        if (body.length > 64 * 1024) request.destroy(new Error('Lifecycle controller response is too large.'));
      });
      response.on('end', () => {
        let parsed;
        try {
          parsed = body ? JSON.parse(body) : {};
        } catch {
          reject(new Error('Lifecycle controller returned an invalid response.'));
          return;
        }
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(parsed.error || 'Lifecycle controller request failed.'));
          return;
        }
        resolve(parsed);
      });
    });

    request.setTimeout(REQUEST_TIMEOUT_MS, () => request.destroy(new Error('Lifecycle controller did not respond.')));
    request.on('error', reject);
    request.end();
  });
}

async function getLifecycleStatus({ id = '', offset = 0 } = {}) {
  try {
    return await requestLifecycleController({ path: `/status?${new URLSearchParams({ id, offset })}` });
  } catch (error) {
    /*
      The legacy development/server installation deliberately has no lifecycle
      controller. Report that as an unavailable capability so the existing
      in-process restart remains usable instead of turning absence into a noisy
      server error.
    */
    return {
      available: false,
      state: 'unavailable',
      message: error.message,
      operation: null,
      updateAvailable: null,
    };
  }
}

function requestImageOperation(path, tag) {
  if (tag !== undefined && typeof tag !== 'string') throw new Error('Container tag must be a string.');
  return requestLifecycleController({ method: 'POST', path: tag === undefined ? path : `${path}?tag=${encodeURIComponent(tag)}` });
}

module.exports = {
  checkForUpdate: (tag) => requestImageOperation('/check', tag),
  getLifecycleStatus,
  restartApplication: () => requestLifecycleController({ method: 'POST', path: '/restart' }),
  updateApplication: (tag) => requestImageOperation('/update', tag),
};
