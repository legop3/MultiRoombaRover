// Runs the ffmpeg process that re-encodes the camera's RTSP feed into MediaMTX.
const { spawn } = require('child_process');

const STATE_SYNC_MS = 10000;
const RTSP_TIMEOUT_US = 10000000;
const RESTART_DELAY_MS = 1500;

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
    const allowed = new Set([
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
    if (!allowed.has(key)) return false;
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
    /*
      The full-quality autotrack profile is H265, which is the right camera-side
      feed but has been unreliable through browser WHEP playback. Re-encoding is
      intentionally kept here, at the single camera publisher boundary, so the
      rest of the video auth/session/UI code still sees one normal MediaMTX path.

      The camera audio is AAC LC at 16 kHz mono. Keep it inline with the video so
      the PTZ camera remains one MediaMTX/WHEP source, but transcode it to Opus
      because that is the WebRTC-friendly audio codec browsers should negotiate
      through MediaMTX. This avoids creating a rover-style separate audio stream
      for a camera that already provides synchronized audio in the RTSP feed.

      These encoder settings trade compression efficiency for control latency:
      ultrafast avoids deep analysis, zerolatency disables x264 buffering, bf=0
      removes B-frames, and the 20-frame GOP matches the camera's observed 20fps
      autotrack stream so the browser gets frequent keyframes without forcing a
      huge bitrate spike. The explicit x264 params turn off lookahead buffering
      that is useful for compression quality but harmful when the camera is being
      driven live. Sliced threads allow x264 to keep some parallelism without
      waiting on future frames the way normal frame-threading can.

      Keep RTSP demuxing conservative here. More aggressive "drop stale frames"
      flags caused this camera stream to freeze after running for a while, so the
      safer latency knob is to keep the encoder light and avoid building delay
      inside x264 itself.

      The camera can restart while ffmpeg keeps its old TCP/RTSP session open and
      continues publishing a useless black output stream. The timeout options are
      input-side failure detectors: when the RTSP socket stops producing usable
      reads for long enough, ffmpeg should exit instead of staying attached to the
      dead session. The existing exit handler then starts a new process, which is
      the part that creates a fresh RTSP connection after the camera comes back.

      The MediaMTX output uses RTSP over TCP, matching every rover publisher and
      server-local reader. Keeping one media transport avoids the incompatible
      empty SRT ACKACK packets produced between GoSRT and Fedora's newer libSRT.
    */
    const proc = spawn('ffmpeg', [
      '-hide_banner',
      '-loglevel',
      'warning',
      '-nostdin',
      '-progress',
      'pipe:2',
      '-stats_period',
      '2',
      '-fflags',
      'nobuffer',
      '-flags',
      'low_delay',
      '-rtsp_transport',
      'tcp',
      '-timeout',
      String(RTSP_TIMEOUT_US),
      '-i',
      input,
      '-map',
      '0:v:0',
      '-map',
      '0:a:0',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-tune',
      'zerolatency',
      '-threads',
      '8',
      '-x264-params',
      'sliced-threads=1:sync-lookahead=0:rc-lookahead=0:keyint=20:min-keyint=20:scenecut=0',
      '-bf',
      '0',
      '-g',
      '20',
      '-keyint_min',
      '20',
      '-sc_threshold',
      '0',
      ...(cameraConfig.videoBitrateKbps > 0 ? ['-b:v', cameraConfig.videoBitrateKbps + 'k', '-maxrate', cameraConfig.videoBitrateKbps + 'k', '-bufsize', cameraConfig.videoBitrateKbps * 2 + 'k'] : []),
      ...(cameraConfig.resolutionPercent < 100 ? ['-vf', `scale='max(2,trunc(iw*${cameraConfig.resolutionPercent}/200)*2)':-2`] : []),
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'libopus',
      '-application',
      'lowdelay',
      '-frame_duration',
      '10',
      '-b:a',
      '32k',
      '-ac',
      '1',
      '-ar',
      '48000',
      '-strict',
      '-2',
      '-flush_packets',
      '1',
      '-rtsp_transport',
      'tcp',
      '-f',
      'rtsp',
      output,
    ], { stdio: ['ignore', 'ignore', 'pipe'] });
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
