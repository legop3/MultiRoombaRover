#!/usr/bin/env bash
# Installs what live_h264.py needs: GStreamer with the Pi hardware encoder
# element, its Python bindings, and ffmpeg for the RTSP republisher.
set -eo pipefail
have_live_h264() {
  command -v ffmpeg >/dev/null || return 1
  python3 -c 'import gi; gi.require_version("Gst", "1.0"); from gi.repository import Gst' 2>/dev/null || return 1
  for element in v4l2src v4l2h264enc h264parse fdsink videotestsrc; do
    gst-inspect-1.0 "$element" >/dev/null 2>&1 || return 1
  done
}
if ! have_live_h264; then
  apt-get update && apt-get install -y ffmpeg python3-gi gir1.2-gstreamer-1.0 gstreamer1.0-tools \
    gstreamer1.0-plugins-base gstreamer1.0-plugins-good gstreamer1.0-plugins-bad
fi
