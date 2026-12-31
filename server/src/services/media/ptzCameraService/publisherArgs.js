// The ffmpeg command that turns the camera's RTSP feed into a browser-friendly one.
const RTSP_TIMEOUT_US = 10000000;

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
function buildPublisherArgs({ input, output, videoBitrateKbps, resolutionPercent }) {
  return [
    '-hide_banner',
    '-loglevel', 'warning',
    '-nostdin',
    '-progress', 'pipe:2',
    '-stats_period', '2',
    '-fflags', 'nobuffer',
    '-flags', 'low_delay',
    '-rtsp_transport', 'tcp',
    '-timeout', String(RTSP_TIMEOUT_US),
    '-i', input,
    '-map', '0:v:0',
    '-map', '0:a:0',
    '-c:v', 'libx264',
    '-preset', 'ultrafast',
    '-tune', 'zerolatency',
    '-threads', '8',
    '-x264-params', 'sliced-threads=1:sync-lookahead=0:rc-lookahead=0:keyint=20:min-keyint=20:scenecut=0',
    '-bf', '0',
    '-g', '20',
    '-keyint_min', '20',
    '-sc_threshold', '0',
    ...(videoBitrateKbps > 0
      ? ['-b:v', `${videoBitrateKbps}k`, '-maxrate', `${videoBitrateKbps}k`, '-bufsize', `${videoBitrateKbps * 2}k`]
      : []),
    ...(resolutionPercent < 100 ? ['-vf', `scale='max(2,trunc(iw*${resolutionPercent}/200)*2)':-2`] : []),
    '-pix_fmt', 'yuv420p',
    '-c:a', 'libopus',
    '-application', 'lowdelay',
    '-frame_duration', '10',
    '-b:a', '32k',
    '-ac', '1',
    '-ar', '48000',
    '-strict', '-2',
    '-flush_packets', '1',
    '-rtsp_transport', 'tcp',
    '-f', 'rtsp',
    output,
  ];
}

module.exports = { buildPublisherArgs };
