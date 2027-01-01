// Runs the ffmpeg process that re-encodes the camera's RTSP feed into MediaMTX.
const { spawn } = require('child_process');
const { buildPublisherArgs } = require('./publisherArgs');

const STATE_SYNC_MS = 10000;
const RESTART_DELAY_MS = 1500;
const PROGRESS_KEYS = new Set([
  'frame',
  'fps',
  'stream_0_0_q',
  'bitrate',
  'total_size',
  'out_time_us',
  'out_time_ms',
  'out_time',
  'dup_frames',
  'drop_frames',
  'speed',
  'progress',
]);

function createPublisher({ camera, cameraConfig, streamPath }) {
  const { state, logger, emitChange } = camera;
  let ffmpeg = null;
  let restartTimer = null;
  let stateSyncTimer = null;

  function scheduleStateSync(reason = 'publisher') {
    /*
      ffmpeg can print many warning/progress lines in bursts. Keep the latest text
      in state immediately, but debounce session sync so one noisy transcoder does
      not force every connected client to resync for each stderr chunk.
    */
    if (stateSyncTimer) return;
    stateSyncTimer = setTimeout(() => {
      stateSyncTimer = null;
      emitChange(reason);
    }, STATE_SYNC_MS);
  }

  function updateState(patch = {}, reason = 'publisher') {
    state.publisher = {
      ...(state.publisher || {}),
      ...patch,
    };
    emitChange(reason);
  }

  function parseProgressLine(line) {
    /*
      ffmpeg's "-progress pipe:2" emits simple key=value telemetry on stderr.
      Warning lines also arrive on stderr, so keep parsing narrow: only accept the
      known progress keys and let everything else remain user-visible stderr.
      This gives the UI enough signal to tell whether the transcoder is actually
      falling behind without flooding normal server logs.
    */
    const match = String(line || '').match(/^([a-zA-Z_][a-zA-Z0-9_]*)=(.*)$/);
    if (!match) return false;
    const [, key, rawValue] = match;
    if (!PROGRESS_KEYS.has(key)) return false;
    state.publisher = {
      ...(state.publisher || {}),
      progress: {
        ...(state.publisher?.progress || {}),
        [key]: rawValue,
        updatedAt: Date.now(),
      },
      lastEvent: 'progress',
    };
    return true;
  }

  function handleStderr(chunk) {
    const text = String(chunk || '').trim();
    if (!text) return;
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const warningLines = [];

    lines.forEach((line) => {
      if (!parseProgressLine(line)) warningLines.push(line);
    });

    if (warningLines.length) {
      state.publisher = {
        ...(state.publisher || {}),
        lastStderr: warningLines.join('\n').slice(-1000),
        lastEvent: 'stderr',
      };
    }

    scheduleStateSync(warningLines.length ? 'publisher-stderr' : 'publisher-progress');
  }

  function addCredentialsToRtsp(rawUri) {
    const parsed = new URL(rawUri);
    if (!parsed.username) parsed.username = cameraConfig.username;
    if (!parsed.password) parsed.password = cameraConfig.password;
    return parsed.toString();
  }

  function stop() {
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    if (ffmpeg) {
      try {
        ffmpeg.kill('SIGTERM');
      } catch {}
      ffmpeg = null;
    }
    updateState({
      running: false,
      pid: null,
      restartAt: null,
      lastEvent: 'stopped',
    }, 'publisher-stop');
  }

  function scheduleRestart(reason = 'publisher-restart') {
    /*
      The publisher's recovery rule is intentionally simple: ffmpeg owns the RTSP
      connection, and this service starts a fresh process whenever that connection
      causes ffmpeg to exit. Clearing any existing timer first prevents a burst of
      quick exits from scheduling multiple competing replacement publishers.
    */
    if (!camera.isEnabled() || !state.rtspUri) return null;
    if (restartTimer) {
      clearTimeout(restartTimer);
      restartTimer = null;
    }
    const restartAt = Date.now() + RESTART_DELAY_MS;
    restartTimer = setTimeout(() => {
      restartTimer = null;
      start();
    }, RESTART_DELAY_MS);
    updateState({
      restartAt,
      restartCount: Number(state.publisher?.restartCount || 0) + 1,
      lastEvent: reason,
    }, 'publisher-restart-scheduled');
    return restartAt;
  }

  function start() {
    if (!camera.isEnabled() || !state.rtspUri || ffmpeg) return;
    const input = addCredentialsToRtsp(state.rtspUri);
    const output = `rtsp://127.0.0.1:8554/${encodeURIComponent(streamPath)}`;
    const proc = spawn('ffmpeg', buildPublisherArgs({
      input,
      output,
      videoBitrateKbps: cameraConfig.videoBitrateKbps,
      resolutionPercent: cameraConfig.resolutionPercent,
    }), { stdio: ['ignore', 'ignore', 'pipe'] });
    ffmpeg = proc;
    updateState({
      running: true,
      pid: proc.pid || null,
      startedAt: Date.now(),
      restartAt: null,
      exitCode: null,
      exitSignal: null,
      exitedAt: null,
      lastEvent: 'started',
    }, 'publisher-start');
    proc.stderr.on('data', (chunk) => {
      if (ffmpeg === proc && !camera.isRetired()) handleStderr(chunk);
    });
    proc.on('error', (err) => {
      if (!camera.isRetired()) logger.warn('PTZ publisher failed', { error: err.message });
    });
    proc.on('exit', (code, signal) => {
      if (ffmpeg !== proc || camera.isRetired()) return;
      ffmpeg = null;
      logger.warn('publisher exited', { code, signal, lastStderr: state.publisher?.lastStderr || null });
      const restartAt = camera.isEnabled() && state.rtspUri ? Date.now() + RESTART_DELAY_MS : null;
      updateState({
        running: false,
        pid: null,
        restartAt,
        exitCode: code,
        exitSignal: signal,
        exitedAt: Date.now(),
        lastEvent: restartAt ? 'restarting' : 'exited',
      }, 'publisher-exit');
      if (restartAt) scheduleRestart('restarting');
    });
    logger.info('Started PTZ stream publisher', { streamPath, encoder: 'libx264' });
  }

  function dispose() {
    stop();
    clearTimeout(stateSyncTimer);
  }

  return { start, dispose };
}

module.exports = { createPublisher };
