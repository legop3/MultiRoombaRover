#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"

if [[ "$2" == 8000hz ]]; then
  # Preserve the preset's resampling while both processes run concurrently.
  "$here/tts-stream" "$@" |
    ffmpeg -nostdin -v error -f wav -ignore_length 1 -i pipe:0 -ar 8000 -ac 1 -c:a pcm_s16le -f wav pipe:1
else
  exec "$here/tts-stream" "$@"
fi
