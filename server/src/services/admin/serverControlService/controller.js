// Restricted Container Lifecycle Controller
// Purpose: Pulls and replaces only the fixed MultiRover application container through Docker's local API.
// Scope: Runs as the private lifecycle Compose service; it exposes no TCP listener and accepts tags only within the deployment-configured repository.
const fs = require('fs');
const path = require('path');
const http = require('http');
const { randomUUID } = require('crypto');
const { createInterface } = require('readline');
const Docker = require('dockerode');

const docker = new Docker({ socketPath: '/var/run/docker.sock' });
const TARGET_CONTAINER_NAME = 'multirover';
const TARGET_IMAGE = process.env.MULTIROVER_TARGET_IMAGE || 'ghcr.io/legop3/multiroombarover:latest';
// A registry port is not a tag separator. Strip a digest before splitting the tag.
const configuredName = TARGET_IMAGE.split('@')[0];
const tagSeparator = configuredName.lastIndexOf(':');
const hasConfiguredTag = tagSeparator > configuredName.lastIndexOf('/');
const IMAGE_REPOSITORY = hasConfiguredTag ? configuredName.slice(0, tagSeparator) : configuredName;
const DEFAULT_TAG = TARGET_IMAGE.includes('@') ? null : (hasConfiguredTag ? configuredName.slice(tagSeparator + 1) : 'latest');
const SOCKET_PATH = process.env.MULTIROVER_LIFECYCLE_SOCKET || '/run/multirover/lifecycle.sock';
// Status belongs beside the controller's private socket instead of in the
// application's data volume. The controller runs as root for Docker access;
// keeping it out of /data prevents it from creating directories that the
// non-root application cannot later use for replay and audio runtime work.
const STATUS_PATH = process.env.MULTIROVER_LIFECYCLE_STATUS || '/run/multirover/status.json';
const HEALTH_TIMEOUT_MS = 2 * 60 * 1000;
const HEALTH_POLL_MS = 1000;

let operationRunning = false;
let status = readStatus();
// A repository change in Compose invalidates the previous repository's selection.
if (status.selectedRepository !== IMAGE_REPOSITORY) {
  status.selectedRepository = IMAGE_REPOSITORY;
  status.selectedTag = DEFAULT_TAG;
}

function selectedImage() {
  return status.selectedTag ? `${IMAGE_REPOSITORY}:${status.selectedTag}` : TARGET_IMAGE;
}

function publicStatus() {
  return {
    ...status,
    configuredImage: TARGET_IMAGE,
    repository: IMAGE_REPOSITORY,
    targetImage: selectedImage(),
  };
}

function requestedImage(tag) {
  if (tag === null) return { imageReference: selectedImage(), tag: status.selectedTag };
  if (!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/.test(tag)) {
    throw new Error('Enter a valid container tag (1–128 letters, numbers, underscores, periods, or hyphens).');
  }
  return { imageReference: `${IMAGE_REPOSITORY}:${tag}`, tag };
}

function readStatus() {
  try {
    const saved = JSON.parse(fs.readFileSync(STATUS_PATH, 'utf8'));
    // A controller replacement cannot resume an in-flight Docker operation.
    // Preserve its history but make the interrupted result explicit.
    if (saved.state === 'running') {
      return {
        ...saved,
        state: 'failed',
        message: 'The lifecycle controller restarted before the operation completed.',
        completedAt: Date.now(),
      };
    }
    return saved;
  } catch (error) {
    if (error.code !== 'ENOENT') process.stderr.write(`Unable to read lifecycle status: ${error.message}\n`);
    return {
      state: 'idle',
      operation: null,
      message: 'No lifecycle operation has run yet.',
      startedAt: null,
      completedAt: null,
      runningImage: null,
      availableImage: null,
      updateAvailable: null,
      rollback: null,
    };
  }
}

function writeStatus(patch) {
  const nextStatus = { ...status, ...patch };
  fs.mkdirSync(path.dirname(STATUS_PATH), { recursive: true });
  const temporaryPath = `${STATUS_PATH}.tmp`;
  fs.writeFileSync(temporaryPath, `${JSON.stringify(nextStatus, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(temporaryPath, STATUS_PATH);
  status = nextStatus;
  return status;
}

// Keep the latest operation beside its status. A byte cursor lets a reconnecting
// browser catch up without sending the entire Docker transcript on every poll.
const LOG_PATH = `${STATUS_PATH}.log`;
function logOutput(message) {
  fs.appendFileSync(LOG_PATH, `${new Date().toISOString()}  ${message}\n`, { mode: 0o600 });
}

function logPage(url) {
  if (!status.operationId) return {};
  const requested = Number(url.searchParams.get('offset'));
  const fd = fs.openSync(LOG_PATH, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const offset = url.searchParams.get('id') === status.operationId &&
      Number.isSafeInteger(requested) && requested >= 0 && requested <= size ? requested : 0;
    const buffer = Buffer.alloc(8193);
    const read = fs.readSync(fd, buffer, 0, buffer.length, offset);
    let end = Math.min(read, buffer.length - 1);
    // Resume at a whole UTF-8 character even when Docker emits non-ASCII text.
    while (end > 0 && (buffer[end] & 0xc0) === 0x80) end--;
    return { output: buffer.toString('utf8', 0, end), nextOffset: offset + end, more: offset + end < size };
  } finally {
    fs.closeSync(fd);
  }
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function inspectTargetContainer() {
  return docker.getContainer(TARGET_CONTAINER_NAME).inspect();
}

async function inspectLocalTargetImage(imageReference = selectedImage()) {
  try {
    return await docker.getImage(imageReference).inspect();
  } catch (error) {
    if (error.statusCode === 404) return null;
    throw error;
  }
}

async function pullTargetImage(imageReference = selectedImage()) {
  logOutput(`Pull ${imageReference}`);
  const stream = await new Promise((resolve, reject) => {
    docker.pull(imageReference, (error, pullStream) => (error ? reject(error) : resolve(pullStream)));
  });
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      const error = event.errorDetail?.message || event.error;
      if (error) throw new Error(error);
      logOutput([event.id, event.status, event.progress].filter(Boolean).join(' ') || line);
    }
    if (stream.complete === false) throw new Error('Docker pull stream closed before completion.');
  } finally {
    lines.close();
    stream.destroy();
  }
  const image = await inspectLocalTargetImage(imageReference);
  if (!image) throw new Error('Docker finished pulling but the target image is unavailable.');
  logOutput(`Pulled ${image.Id}`);
  return image;
}

function environmentMap(values = []) {
  const result = new Map();
  values.forEach((entry) => {
    const separator = String(entry).indexOf('=');
    const key = separator >= 0 ? entry.slice(0, separator) : entry;
    result.set(key, String(entry));
  });
  return result;
}

function mergeEnvironment({ current = [], previousDefaults = [], nextDefaults = [] }) {
  const previous = environmentMap(previousDefaults);
  const overrides = current.filter((entry) => previous.get(String(entry).split('=', 1)[0]) !== entry);
  const merged = environmentMap(nextDefaults);
  overrides.forEach((entry) => merged.set(String(entry).split('=', 1)[0], entry));
  return [...merged.values()];
}

async function buildReplacementOptions({ current, imageReference }) {
  const [previousImage, nextImage] = await Promise.all([
    docker.getImage(current.Image).inspect(),
    docker.getImage(imageReference).inspect(),
  ]);
  const imageConfig = nextImage.Config || {};

  /*
    Image-owned defaults come from the replacement image so updates can change
    their command, health check, or runtime environment. Only environment
    values that Compose overrode on the running container survive. HostConfig
    is copied intact because it contains the named volume, host networking,
    device access, capability, security, and restart-policy contract.
  */
  return {
    name: TARGET_CONTAINER_NAME,
    Image: imageReference,
    AttachStdin: false,
    AttachStdout: false,
    AttachStderr: false,
    Tty: false,
    OpenStdin: false,
    StdinOnce: false,
    Env: mergeEnvironment({
      current: current.Config?.Env,
      previousDefaults: previousImage.Config?.Env,
      nextDefaults: imageConfig.Env,
    }),
    Cmd: imageConfig.Cmd,
    Entrypoint: imageConfig.Entrypoint,
    WorkingDir: imageConfig.WorkingDir,
    User: imageConfig.User,
    ExposedPorts: imageConfig.ExposedPorts,
    Volumes: imageConfig.Volumes,
    Healthcheck: imageConfig.Healthcheck,
    StopSignal: imageConfig.StopSignal,
    StopTimeout: imageConfig.StopTimeout,
    Labels: { ...(imageConfig.Labels || {}), ...(current.Config?.Labels || {}) },
    HostConfig: current.HostConfig,
  };
}

async function removeContainerIfPresent() {
  const container = docker.getContainer(TARGET_CONTAINER_NAME);
  try {
    const current = await container.inspect();
    if (current.State?.Running) {
      try {
        logOutput(`Stop container ${current.Id}`);
        await container.stop({ t: 20 });
      } catch (error) {
        if (error.statusCode !== 304) throw error;
      }
    }
    logOutput(`Remove container ${current.Id}`);
    await container.remove();
  } catch (error) {
    if (error.statusCode !== 404) throw error;
  }
}

async function replaceContainer(options) {
  await removeContainerIfPresent();
  logOutput(`Create container ${TARGET_CONTAINER_NAME} from ${options.Image}`);
  const replacement = await docker.createContainer(options);
  logOutput(`Start container ${replacement.id}`);
  await replacement.start();
  return replacement;
}

async function waitForHealthyContainer() {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  let lastObservation;
  while (Date.now() < deadline) {
    const current = await inspectTargetContainer();
    const health = current.State?.Health?.Status;
    const probe = current.State?.Health?.Log?.at(-1);
    const observation = [current.State?.Status, health, probe?.End].join(' ');
    if (observation !== lastObservation) {
      logOutput(`Container ${current.Id} ${observation}${probe ? ` exit=${probe.ExitCode} ${probe.Output.trim()}` : ''}`);
      lastObservation = observation;
    }
    if (current.State?.Running && health === 'healthy') return current;
    if (health === 'unhealthy') throw new Error('The replacement container failed its health check.');
    await sleep(HEALTH_POLL_MS);
  }
  throw new Error('The replacement container did not become healthy in time.');
}

async function inspectImageStatus() {
  const [container, image] = await Promise.all([
    inspectTargetContainer(),
    inspectLocalTargetImage(),
  ]);
  return {
    runningImage: container.Image,
    runningImageReference: container.Config?.Image || null,
    availableImage: image?.Id || null,
    updateAvailable: image ? container.Image !== image.Id : null,
  };
}

async function runCheck({ imageReference }) {
  const image = await pullTargetImage(imageReference);
  const current = await inspectTargetContainer();
  logOutput(`Running container ${current.Id} uses ${current.Image}`);
  writeStatus({ runningImage: current.Image });
  return current.Image === image.Id ? `${imageReference} matches the running image.` : `${imageReference} differs from the running image.`;
}

async function runRestart() {
  writeStatus({ message: 'Restarting the application container…' });
  logOutput(`Restart container ${TARGET_CONTAINER_NAME}`);
  await docker.getContainer(TARGET_CONTAINER_NAME).restart({ t: 20 });
  await waitForHealthyContainer();
  writeStatus(await inspectImageStatus());
  return 'The application container restarted successfully.';
}
async function removeUnusedImages() {
  try {
    const { SpaceReclaimed } = await docker.pruneImages({
      filters: { dangling: ['false'], label: ['org.opencontainers.image.title=MultiRoombaRover'] },
    });
    logOutput(`Removed unused images, freeing ${Math.round(SpaceReclaimed / 1e6)} MB`);
  } catch (error) {
    logOutput(`Image cleanup failed: ${error.message}`);
  }
}

async function runUpdate({ imageReference, tag }) {
  writeStatus({ message: `Pulling ${imageReference}…`, rollback: null });
  const targetImage = await pullTargetImage(imageReference);
  const previousContainer = await inspectTargetContainer();
  const previousImage = previousContainer.Image;
  // Prepare both configurations while the original container and image are intact.
  const replacement = await buildReplacementOptions({ current: previousContainer, imageReference: targetImage.Id });
  const rollback = await buildReplacementOptions({ current: previousContainer, imageReference: previousImage });

  try {
    writeStatus({
      message: 'Replacing the application container…',
      runningImage: previousImage,
      availableImage: targetImage.Id,
      updateAvailable: previousImage !== targetImage.Id,
    });
    await replaceContainer(replacement);
    writeStatus({ message: 'Waiting for the updated application to become healthy…' });
    const healthy = await waitForHealthyContainer();
    writeStatus({
      // Commit the tag only once the replacement passes its health check.
      selectedRepository: IMAGE_REPOSITORY,
      selectedTag: tag,
      runningImage: healthy.Image,
      runningImageReference: healthy.Config?.Image || null,
      availableImage: targetImage.Id,
      updateAvailable: false,
    });
    await removeUnusedImages();
    return previousImage === targetImage.Id
      ? 'The current application image was restarted successfully.'
      : 'The application was updated successfully.';
  } catch (error) {
    logOutput(`${error.message}. Restoring ${previousImage}`);
    writeStatus({ message: 'The update failed; restoring the previous application image…' });
    try {
      await replaceContainer(rollback);
      await waitForHealthyContainer();
      writeStatus({
        rollback: { status: 'succeeded', image: previousImage, completedAt: Date.now() },
        runningImage: previousImage,
        updateAvailable: true,
      });
    } catch (rollbackError) {
      writeStatus({
        rollback: { status: 'failed', image: previousImage, error: rollbackError.message, completedAt: Date.now() },
      });
      throw new Error(`${error.message} Rollback also failed: ${rollbackError.message}`);
    }
    throw new Error(`${error.message} The previous image was restored.`);
  }
}

function queueOperation(operation, runner, operationTarget = TARGET_CONTAINER_NAME) {
  if (operationRunning) throw new Error('Another lifecycle operation is already running.');
  writeStatus({
    state: 'running',
    operationId: randomUUID(),
    operationTarget,
    rollback: null,
    operation,
    message: `Starting ${operation}…`,
    startedAt: Date.now(),
    completedAt: null,
  });

  fs.writeFileSync(LOG_PATH, '', { mode: 0o600 });
  operationRunning = true;
  // Respond to the application before replacement disconnects its Socket.IO
  // clients. The persisted status remains available when the new process asks
  // for the result after reconnecting.
  setTimeout(async () => {
    try {
      const message = await runner();
      logOutput(message);
      writeStatus({ state: 'succeeded', message, completedAt: Date.now() });
    } catch (error) {
      writeStatus({ state: 'failed', message: error.message, completedAt: Date.now() });
      logOutput(error.message);
    } finally {
      operationRunning = false;
    }
  }, 500);
  return publicStatus();
}

function sendJson(response, statusCode, value) {
  response.writeHead(statusCode, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(value));
}

const server = http.createServer((request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (request.method === 'GET' && url.pathname === '/status') {
      const inventory = operationRunning ? Promise.resolve() : inspectImageStatus();
      inventory.catch(() => null).then((images) => {
        sendJson(response, 200, { available: true, ...publicStatus(), ...images, ...logPage(url) });
      }).catch((error) => sendJson(response, 500, { error: error.message }));
      return;
    }
    if (request.method === 'POST' && request.url === '/restart') {
      sendJson(response, 202, { available: true, ...queueOperation('restart', runRestart) });
      return;
    }
    if (request.method === 'POST' && ['/update', '/check'].includes(url.pathname)) {
      const target = requestedImage(url.searchParams.get('tag'));
      const check = url.pathname === '/check';
      queueOperation(check ? 'check' : 'update', () => check ? runCheck(target) : runUpdate(target), target.imageReference);
      sendJson(response, 202, { available: true, ...publicStatus() });
      return;
    }
    sendJson(response, 404, { error: 'Lifecycle operation not found.' });
  } catch (error) {
    sendJson(response, 409, { error: error.message });
  }
});

fs.mkdirSync(path.dirname(SOCKET_PATH), { recursive: true });
fs.rmSync(SOCKET_PATH, { force: true });
server.listen(SOCKET_PATH, () => {
  // The application runs as uid 1000 while this Docker-authorized controller
  // runs as root. The socket carries only the fixed API above, so permitting
  // the application user to connect does not expose arbitrary Docker access.
  fs.chmodSync(SOCKET_PATH, 0o666);
  process.stdout.write(`Lifecycle controller listening on ${SOCKET_PATH}\n`);
});

function stop() {
  server.close(() => {
    fs.rmSync(SOCKET_PATH, { force: true });
    process.exit(0);
  });
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
