#!/usr/bin/env bash
# Rover Snapshot Writer Hook
# Purpose: Runs under mediaMTX runOnReady to keep per-rover JPEG snapshots updated on disk.
# Scope: Writes only rover video path snapshots and ignores audio/forward/room paths.
set -euo pipefail

PATH_NAME="${MTX_PATH:-}"

# Node resolves and supplies SERVER_DATA_DIR when it starts MediaMTX, and
# MediaMTX carries that environment into this runOnReady hook. Requiring that
# single root prevents the writer from silently recreating the former /var/lib
# snapshot store while the readers are looking inside the mounted data folder.
if [[ -z "${SERVER_DATA_DIR:-}" ]]; then
  echo "SERVER_DATA_DIR is required for rover snapshot output" >&2
  exit 1
fi
SNAP_DIR="${SERVER_DATA_DIR}/rover-snapshots"

# Ignore non-rover-video paths.
case "$PATH_NAME" in
  ""|*-audio|*-fwd|*-tts|room/*)
    exit 0
    ;;
esac

mkdir -p "$SNAP_DIR"

FILTER="fps=1"
QUALITY="6"

case "$PATH_NAME" in
  ptz-camera)
    # PTZ snapshots are shown to non-operators specifically to avoid sending the
    # full live video stream. The PTZ publisher is full-resolution 16:9 video,
    # so resize the JPEGs at the snapshot writer boundary before Node ever reads
    # and fans them out over Socket.IO.
    FILTER="fps=1,scale=480:-2"
    QUALITY="10"
    ;;
esac

exec ffmpeg -hide_banner -loglevel warning -nostdin -y \
  -rtsp_transport tcp \
  -i "rtsp://127.0.0.1:8554/${PATH_NAME}" \
  -an \
  -vf "$FILTER" \
  -q:v "$QUALITY" \
  -update 1 \
  "${SNAP_DIR}/${PATH_NAME}.jpg"
