// Owns one camera configuration's connections, media publisher and motion pipeline.
// Instances are retired on reconfiguration; their asynchronous work never owns
// the replacement instance's state or devices.
const { Cam } = require('onvif');
const { createPtzAudioPlayback } = require('./audioPlayback');
const { getErrorMessage } = require('./errors');
const { createMotionControls } = require('./motion');
const { createPresetControls } = require('./presets');
const { createPublisher } = require('./publisher');
const { createReolinkControls } = require('./reolinkControls');
const { createSnapshotPoller } = require('./snapshots');

const PTZ_CAMERA_ID = 'ptz-camera';
const PTZ_STREAM_PATH = 'ptz-camera';
const DEFAULT_ONVIF_PORT = 8000;
const DEFAULT_PROFILE_TOKEN = '003';

function createCameraRuntime({ cameraConfig, logger, events, onChange, getSocketLabel, startAfter = Promise.resolve() }) {
  const configuredOn = Boolean(cameraConfig.enabled);
  let retired = false;
  let initialization = null;
  let onvifCam = null;
  const state = {
    initialized: false,
    initializing: false,
    error: null,
    profileToken: String(cameraConfig.profileToken || DEFAULT_PROFILE_TOKEN),
    rtspUri: null,
    streamPath: PTZ_STREAM_PATH,
    status: null,
    light: null,
    ir: null,
    presets: [],
    presetsError: null,
    publisher: {
      running: false,
      pid: null,
      startedAt: null,
      restartAt: null,
      restartCount: 0,
      exitCode: null,
      exitSignal: null,
      exitedAt: null,
      lastStderr: '',
      progress: null,
      lastEvent: 'idle',
    },
    reolinkApi: {
      connected: false,
      connecting: false,
      lastError: null,
      lastConnectedAt: null,
      lastEvent: 'idle',
    },
  };

  // What each part below needs to know about the runtime that owns it.
  const camera = {
    state,
    logger,
    isRetired: () => retired,
    isEnabled: () => configuredOn && !retired,
    assertActive() {
      if (retired) throw new Error('PTZ configuration changed');
    },
    emitChange(reason) {
      if (!retired) onChange(reason);
    },
  };

  const audioPlayback = createPtzAudioPlayback({
    logger,
    cameraConfig,
    enabled: camera.isEnabled(),
    getSocketLabel,
  });
  const publisher = createPublisher({ camera, cameraConfig, streamPath: PTZ_STREAM_PATH });
  const snapshots = createSnapshotPoller({ camera, cameraId: PTZ_CAMERA_ID, events, streamPath: PTZ_STREAM_PATH });
  const reolink = createReolinkControls({ camera, cameraConfig, initialize });
  const motion = createMotionControls({ camera, callOnvif, initialize });
  const presets = createPresetControls({
    camera,
    callOnvif,
    initialize,
    forceMotionStop: motion.forceMotionStop,
  });

  function callOnvif(method, options = {}) {
    return new Promise((resolve, reject) => {
      if ((retired && method !== 'stop') || !onvifCam || typeof onvifCam[method] !== 'function') {
        reject(new Error('ONVIF camera is not ready'));
        return;
      }
      onvifCam[method](options, (err, data) => {
        if (retired && method !== 'stop') reject(new Error('PTZ configuration changed'));
        else if (err) reject(err);
        else resolve(data);
      });
    });
  }

  function connectOnvif() {
    return new Promise((resolve, reject) => {
      const cam = new Cam({
        hostname: cameraConfig.host,
        username: cameraConfig.username,
        password: cameraConfig.password,
        port: Number(cameraConfig.onvifPort) || DEFAULT_ONVIF_PORT,
        timeout: 10000,
      }, function handleConnect(err) {
        if (err) reject(err);
        else resolve(this);
      });
      return cam;
    });
  }

  async function getStreamUriForProfile(cam) {
    const profileToken = String(cameraConfig.profileToken || DEFAULT_PROFILE_TOKEN);
    return new Promise((resolve, reject) => {
      cam.getStreamUri({ profileToken, protocol: 'RTSP' }, (err, data) => {
        if (err) reject(err);
        else resolve(data?.uri || data?.Uri || '');
      });
    });
  }

  function initialize() {
    if (!camera.isEnabled()) return Promise.reject(new Error('PTZ camera unavailable'));
    if (state.initialized) return Promise.resolve();
    if (initialization) return initialization;
    state.initializing = true;
    initialization = (async () => {
      try {
        // A replacement waits for the old camera's serialized safety stop.
        await startAfter;
        camera.assertActive();
        const cam = await connectOnvif();
        camera.assertActive();
        onvifCam = cam;
        const uri = await getStreamUriForProfile(cam);
        camera.assertActive();
        state.rtspUri = uri;
        await presets.refreshPresets('initialize-presets', { alreadyConnected: true });
        camera.assertActive();
        state.initialized = true;
        state.error = null;
        publisher.start();
        snapshots.start();
        reolink.refresh().catch((err) => {
          if (!retired) logger.warn('initial Reolink state refresh failed', { error: getErrorMessage(err) });
        });
      } catch (err) {
        if (!retired) state.error = getErrorMessage(err);
        throw err;
      } finally {
        state.initializing = false;
        initialization = null;
        camera.emitChange('initialize');
      }
    })();
    return initialization;
  }

  function stop() {
    retired = true;
    publisher.dispose();
    snapshots.dispose();
    reolink.dispose();
    audioPlayback.dispose();
    return motion.forceMotionStop('configuration-change').finally(() => { onvifCam = null; });
  }

  return {
    state,
    initialize,
    stop,
    queueMotionIntent: motion.queueMotionIntent,
    forceMotionStop: motion.forceMotionStop,
    listPresets: presets.listPresets,
    gotoPreset: presets.gotoPreset,
    createPreset: presets.createPreset,
    removePreset: presets.removePreset,
    setSpotlight: reolink.setSpotlight,
    setIr: reolink.setIr,
    disableEmittersForIdle: reolink.disableEmittersForIdle,
    getSnapshot: snapshots.getLatest,
    getAudioState: () => audioPlayback.getState(),
    speakText: (text, options, context, authorize) => audioPlayback.speakText(text, options, context, authorize),
  };
}

module.exports = { createCameraRuntime };
