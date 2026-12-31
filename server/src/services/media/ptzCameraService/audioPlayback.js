// PTZ Camera Audio Playback
// Purpose: Streams server-generated speech to the Reolink TrackMix speaker through Neolink.
// Scope: Owns PTZ talkback delivery. The TTS service owns synthesis and decoding.
const { pipeline } = require('stream/promises');
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const serverTts = require('../../chat/ttsService');

const { resolveDataDir } = require('../../../helpers/dataPaths');
const { collapseWhitespace } = require('../../../helpers/text');

const DEFAULT_CAMERA_NAME = 'trackmix';
const DEFAULT_MEDIA_PORT = 9000;
const DEFAULT_NEOLINK_BIN = '/usr/local/bin/neolink';
const DEFAULT_VOLUME = 0.7;
const MAX_TEXT_CHARS = 512;
const PLAYBACK_TIMEOUT_MS = 45000;

function clampNumber(value, fallback, min, max) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, number));
}

function normalizeSpeech(text) {
  return collapseWhitespace(text).slice(0, MAX_TEXT_CHARS);
}

function tomlString(value) {
  /*
    The generated neolink config is intentionally tiny, so JSON string escaping
    is enough for TOML basic strings and avoids pulling in a TOML writer just to
    persist four operator-configured values.
  */
  return JSON.stringify(String(value || ''));
}

function createPtzAudioPlayback(deps) {
  const {
    logger,
    cameraConfig,
    enabled,
    getSocketLabel,
  } = deps;

  const audioConfig = cameraConfig.audio || {};
  const audioEnabled = audioConfig.enabled === undefined ? Boolean(enabled) : Boolean(audioConfig.enabled);
  const dataRoot = path.join(resolveDataDir(), 'ptz-camera-audio');
  const configPath = path.join(dataRoot, 'neolink-trackmix.toml');
  const cameraName = String(audioConfig.neolinkCameraName || DEFAULT_CAMERA_NAME).trim() || DEFAULT_CAMERA_NAME;
  const mediaPort = Number(audioConfig.mediaPort) || DEFAULT_MEDIA_PORT;
  const neolinkBin = String(audioConfig.neolinkBin || process.env.NEOLINK_BIN || DEFAULT_NEOLINK_BIN).trim();
  const volume = clampNumber(audioConfig.volume, DEFAULT_VOLUME, 0, 4);

  const workerTarget = Symbol(cameraName);
  if (enabled && audioEnabled) serverTts.warmProviders(workerTarget);

  let disposed = false;
  let playbackProc = null;
  let playbackSeq = 0;

  function getState() {
    return {
      enabled: audioEnabled,
      state: playbackProc ? 'playing' : 'idle',
      /*
        This state is sent to browser sessions through ptzCamera public state.
        Keep it operationally useful without leaking server filesystem layout or
        binary paths that are only meaningful to the Node process.
      */
      cameraName,
      volume,
    };
  }

  async function ensureNeolinkConfig() {
    await fsp.mkdir(dataRoot, { recursive: true });
    const host = String(cameraConfig.host || '').trim();
    const username = String(cameraConfig.username || '').trim();
    const password = String(cameraConfig.password || '');
    if (!host || !username || !password) {
      throw new Error('PTZ camera host/username/password required for audio playback');
    }

    const body = [
      'bind = "127.0.0.1"',
      '',
      '[[cameras]]',
      `name = ${tomlString(cameraName)}`,
      `username = ${tomlString(username)}`,
      `password = ${tomlString(password)}`,
      `address = ${tomlString(`${host}:${mediaPort}`)}`,
      'stream = "subStream"',
      '',
    ].join('\n');

    /*
      Write on every playback instead of trying to detect config drift. The file
      is small, and this guarantees a camera password/host configuration change
      is reflected without an extra migration path or manual cleanup.
    */
    await fsp.writeFile(configPath, body, { mode: 0o600 });
    return configPath;
  }

  function stopActivePlayback(reason = 'replace') {
    if (!playbackProc) return;
    const proc = playbackProc;
    playbackProc = null;
    logger.info('Stopping PTZ TTS playback', { reason, pid: proc.pid || null });
    try {
      proc.kill('SIGTERM');
    } catch {
      // noop
    }
    setTimeout(() => {
      if (proc.exitCode == null && proc.signalCode == null) {
        try {
          proc.kill('SIGKILL');
        } catch {
          // noop
        }
      }
    }, 1200);
  }

  async function speakText(text, ttsOptions = {}, context = {}, authorize = () => {}) {
    const cleanText = normalizeSpeech(text);
    if (!cleanText) throw new Error('PTZ TTS text required');
    if (disposed || !audioEnabled) throw new Error('PTZ audio unavailable');
    authorize();
    const neolinkConfigPath = await ensureNeolinkConfig();
    // Config IO can outlive the caller's turn.
    if (disposed) throw new Error('PTZ audio configuration changed');
    authorize();
    stopActivePlayback('new-playback');
    const seq = ++playbackSeq;
    const speech = serverTts.createSpeechStream({ ...ttsOptions, text: cleanText }, cameraName, workerTarget);
    const args = [
      'talk',
      cameraName,
      '-c',
      neolinkConfigPath,
      '--volume',
      String(volume),
      '--microphone',
      '--input-src',
      // Neolink adds decoding, resampling, and camera-specific ADPCM encoding.
      'fdsrc fd=0 ! rawaudioparse format=pcm pcm-format=s16le sample-rate=16000 num-channels=1',
    ];
    const proc = spawn(neolinkBin, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    playbackProc = proc;
    pipeline(speech.output, proc.stdin).catch((err) => {
      if (playbackProc !== proc) return;
      logger.warn('PTZ TTS input failed', { error: err.message, context });
      stopActivePlayback('stream-error');
    });
    let stderr = '';
    const timer = setTimeout(() => {
      if (playbackProc === proc) stopActivePlayback('timeout');
    }, PLAYBACK_TIMEOUT_MS);

    proc.stderr?.on('data', (chunk) => {
      stderr = `${stderr}${String(chunk || '')}`.slice(-4000);
    });
    proc.on('error', (err) => {
      speech.stop();
      clearTimeout(timer);
      if (playbackProc === proc) playbackProc = null;
      logger.warn('PTZ TTS neolink spawn failed', { error: err.message, context });
    });
    proc.on('exit', (code, signal) => {
      speech.stop();
      clearTimeout(timer);
      if (playbackProc === proc) playbackProc = null;
      if (code === 0 || signal === 'SIGTERM') {
        logger.info('PTZ TTS playback finished', { code, signal, context });
        return;
      }
      logger.warn('PTZ TTS playback failed', {
        code,
        signal,
        stderr: stderr.trim().slice(-1000),
        context,
      });
    });

    logger.info('PTZ TTS playback started', {
      pid: proc.pid || null,
      engine: speech.provider,
      actor: context.socketId ? getSocketLabel(context.socketId) : null,
      seq,
    });
    return { pid: proc.pid || null, seq };
  }

  return {
    getState,
    speakText,
    stopActivePlayback,
    dispose: () => {
      disposed = true;
      serverTts.disposeProviders(workerTarget);
      stopActivePlayback('configuration-change');
    },
  };
}

module.exports = {
  createPtzAudioPlayback,
};
