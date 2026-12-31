// Turns held pan, tilt and zoom input into the few ONVIF commands this camera handles well.
const { getErrorMessage } = require('./errors');

// The TrackMix exposes pan/tilt and zoom through the same ONVIF method but does
// not behave as if they were the same kind of motor. Pan/tilt runs smoothly from
// one long ContinuousMove; zoom advances in command-sized increments. Keep the
// timings separate so zoom can repeat quickly without restarting pan/tilt.
const MOTION_WATCHDOG_MS = 650;
const PAN_TILT_TIMEOUT_MS = 10000;
const PAN_TILT_RENEW_MS = 8000;
const ZOOM_PULSE_TIMEOUT_MS = 1000;
const ZOOM_REPEAT_MS = 120;
const STOP_MOTION = Object.freeze({ pan: 0, tilt: 0, zoom: 0 });

function clampUnit(value) {
  const number = Number(value) || 0;
  return Math.max(-1, Math.min(1, number));
}

function normalizeMotionIntent(payload = {}) {
  return {
    pan: clampUnit(payload.pan ?? payload.x),
    tilt: clampUnit(payload.tilt ?? payload.y),
    zoom: clampUnit(payload.zoom),
  };
}

function isMotionIdle(motion = STOP_MOTION) {
  return !motion.pan && !motion.tilt && !motion.zoom;
}

function panTiltMatches(left = STOP_MOTION, right = STOP_MOTION) {
  return left.pan === right.pan && left.tilt === right.tilt;
}

function createMotionControls({ camera, callOnvif, initialize }) {
  const { logger } = camera;
  let motionWatchdogTimer = null;
  let panTiltRenewTimer = null;
  let zoomRepeatTimer = null;
  let desiredMotion = STOP_MOTION;
  let pendingFullStopCommand = false;
  let pendingPanTiltCommand = false;
  let pendingZoomCommand = false;
  let motionCommandPromise = null;

  function clearMotionWatchdog() {
    if (!motionWatchdogTimer) return;
    clearTimeout(motionWatchdogTimer);
    motionWatchdogTimer = null;
  }

  function clearPanTiltRenewal() {
    if (!panTiltRenewTimer) return;
    clearTimeout(panTiltRenewTimer);
    panTiltRenewTimer = null;
  }

  function clearZoomRepeat() {
    if (!zoomRepeatTimer) return;
    clearInterval(zoomRepeatTimer);
    zoomRepeatTimer = null;
  }

  function requestMotionCommands({ fullStop = false, panTilt = false, zoom = false } = {}) {
    pendingFullStopCommand = pendingFullStopCommand || fullStop;
    pendingPanTiltCommand = pendingPanTiltCommand || panTilt;
    pendingZoomCommand = pendingZoomCommand || zoom;
    if (
      motionCommandPromise ||
      (!pendingFullStopCommand && !pendingPanTiltCommand && !pendingZoomCommand)
    ) {
      return motionCommandPromise || Promise.resolve();
    }

    /*
      Keep one ONVIF request in flight at a time, but coalesce independently by
      axis. A zoom timer can tick several times while the camera answers one SOAP
      request; one pending boolean preserves the newest required pulse without
      building a delayed command backlog that would continue after release.
    */
    motionCommandPromise = (async () => {
      while (pendingFullStopCommand || pendingPanTiltCommand || pendingZoomCommand) {
        const sendFullStop = pendingFullStopCommand;
        pendingFullStopCommand = false;
        if (sendFullStop) {
          try {
            /*
              Reserve ONVIF Stop for real all-axis safety events. The TrackMix
              appears to treat even an axis-filtered Stop as global, so ordinary
              user releases below use zero velocity instead.
            */
            await callOnvif('stop', {
              profileToken: camera.state.profileToken,
              panTilt: true,
              zoom: true,
            });
          } catch (err) {
            logger.warn('PTZ full stop command failed', { error: getErrorMessage(err) });
          }
        }

        const sendPanTilt = pendingPanTiltCommand;
        pendingPanTiltCommand = false;
        if (sendPanTilt) {
          const pan = desiredMotion.pan;
          const tilt = desiredMotion.tilt;
          try {
            await initialize();
            if (!pan && !tilt) {
              /*
                Zero pan/tilt velocity stops only that axis under ContinuousMove.
                Do not use ONVIF Stop here: this TrackMix ignores the requested
                axis filter and can also stop zoom that is still being held.
              */
              await callOnvif('continuousMove', {
                profileToken: camera.state.profileToken,
                x: 0,
                y: 0,
                onlySendPanTilt: true,
                timeout: PAN_TILT_TIMEOUT_MS,
              });
            } else {
              await callOnvif('continuousMove', {
                profileToken: camera.state.profileToken,
                x: pan,
                y: tilt,
                onlySendPanTilt: true,
                timeout: PAN_TILT_TIMEOUT_MS,
              });
            }
          } catch (err) {
            logger.warn('PTZ pan/tilt command failed', { error: getErrorMessage(err), pan, tilt });
          }
        }

        const sendZoom = pendingZoomCommand;
        pendingZoomCommand = false;
        if (sendZoom) {
          const zoom = desiredMotion.zoom;
          try {
            await initialize();
            if (zoom) {
              /*
                The TrackMix does not advertise continuous zoom, but physical
                testing showed each accepted zoom-only ContinuousMove advances one
                step. Repeating this axis-only request restores responsive zoom
                without resending or restarting the pan/tilt motor.
              */
              await callOnvif('continuousMove', {
                profileToken: camera.state.profileToken,
                zoom,
                onlySendZoom: true,
                timeout: ZOOM_PULSE_TIMEOUT_MS,
              });
            }
          } catch (err) {
            logger.warn('PTZ zoom command failed', { error: getErrorMessage(err), zoom });
          }
        }
      }
    })().finally(() => {
      motionCommandPromise = null;
      // Cover an intent arriving between the loop check and promise cleanup.
      if (pendingFullStopCommand || pendingPanTiltCommand || pendingZoomCommand) {
        requestMotionCommands();
      }
    });

    return motionCommandPromise;
  }

  function armPanTiltRenewal() {
    clearPanTiltRenewal();
    if (!desiredMotion.pan && !desiredMotion.tilt) return;
    /*
      The camera requires a finite timeout. Renew close to the ten-second limit,
      not on every browser heartbeat, so an unusually long hold stays continuous
      without bringing back the quarter-second motor restarts.
    */
    panTiltRenewTimer = setTimeout(() => {
      panTiltRenewTimer = null;
      requestMotionCommands({ panTilt: true });
      armPanTiltRenewal();
    }, PAN_TILT_RENEW_MS);
  }

  function syncZoomRepeater() {
    clearZoomRepeat();
    if (!desiredMotion.zoom) return;
    // queueMotionIntent sends the first step once after configuring this timer;
    // subsequent ticks retain the old fast hold cadence without a double pulse.
    zoomRepeatTimer = setInterval(() => {
      requestMotionCommands({ zoom: true });
    }, ZOOM_REPEAT_MS);
  }

  function queueMotionIntent(motion, reason = 'input') {
    const nextMotion = normalizeMotionIntent(motion);
    const panTiltChanged = !panTiltMatches(nextMotion, desiredMotion);
    const zoomChanged = nextMotion.zoom !== desiredMotion.zoom;
    desiredMotion = nextMotion;
    clearMotionWatchdog();

    if (!isMotionIdle(nextMotion)) {
      /*
        Socket disconnect normally arrives quickly, but it is not a suitable motor
        safety boundary. Every non-zero browser heartbeat replaces this timer; if
        releases or subsequent heartbeats disappear, the server injects a zero
        intent into the same serialized stream as ordinary control changes.
      */
      motionWatchdogTimer = setTimeout(() => {
        motionWatchdogTimer = null;
        queueMotionIntent(STOP_MOTION, 'watchdog');
      }, MOTION_WATCHDOG_MS);
    }

    /*
      Identical browser heartbeats refresh only the watchdog. They must not touch
      either motor scheduler: pan/tilt already has a long continuous command, and
      zoom has its own 120 ms axis-only repeater.
    */
    const sendPanTilt = panTiltChanged;
    /*
      A live-camera recording proved that both Stop(Zoom=true) and a zero-velocity
      zoom ContinuousMove halt pan/tilt on this firmware. Zoom itself is step-based:
      each non-zero pulse advances once and then settles. Releasing zoom therefore
      means clearing its timer and any coalesced-but-unsent pulse, with no camera
      command at all. The last transmitted pulse retains its finite one-second
      timeout as a backstop.
    */
    if (zoomChanged && !nextMotion.zoom) pendingZoomCommand = false;
    const sendZoom = Boolean(nextMotion.zoom) && zoomChanged;
    if (sendPanTilt) armPanTiltRenewal();
    if (sendZoom) syncZoomRepeater();
    if (zoomChanged && !nextMotion.zoom) clearZoomRepeat();
    const pending = requestMotionCommands({ panTilt: sendPanTilt, zoom: sendZoom });
    pending.catch(() => {});
    return { ok: true, motion: desiredMotion, reason };
  }

  function forceMotionStop(reason = 'safety-stop') {
    /*
      Lifecycle stops force a real all-axis ONVIF Stop even when local state is
      already zero. The browser may have lost its final packet, or the camera may
      have accepted a command whose response has not returned, so deduplicating a
      safety stop would trust precisely the state we are trying to recover from.
    */
    clearPanTiltRenewal();
    clearZoomRepeat();
    queueMotionIntent(STOP_MOTION, reason);
    requestMotionCommands({ fullStop: true });
    return motionCommandPromise || Promise.resolve();
  }

  return { queueMotionIntent, forceMotionStop };
}

module.exports = { createMotionControls };
