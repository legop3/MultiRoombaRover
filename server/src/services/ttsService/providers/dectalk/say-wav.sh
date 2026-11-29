#!/bin/sh
# DECtalk `say` renders a complete WAV file, not a stream. Render PCM16 mono
# 11 kHz (`-e 1`) to a temp file, then emit on stdout for the shared PCM
# decoder, shaping it per the WebSpeak preset:
#   11025hz       PCM16 mono 11025 WAV, unchanged
#   8000hz        downsample to PCM16 mono 8000 WAV (ffmpeg; not native-8k
#                 synthesis, which plain `say` can't emit as PCM16)
#   moonbase_alpha 11025 synth -> 4x zero-order-hold -> PCM16 mono 44100 WAV
# `-pre` sets base voice `[:nX]` + optional `[:phone on]`; DECtalk inline
# `[:...]` commands inside text are still honoured.
set -eu
voice_letter="$1"
format="$2"
phonemes="$3"
text="$4"
here="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp /tmp/dectalk-say.XXXXXX.wav)"
trap 'rm -f "$tmp"' EXIT

pre="[:n${voice_letter}]"
if [ "$phonemes" = "on" ]; then
    pre="$pre[:phone on]"
fi

"$here/say" -e 1 -pre "$pre" -fo "$tmp" -a "$text"

case "$format" in
    8000hz)
        ffmpeg -nostdin -v error -i "$tmp" -ar 8000 -ac 1 -c:a pcm_s16le -f wav -
        ;;
    moonbase_alpha)
        node "$here/moonbase.js" "$tmp"
        ;;
    *)
        cat "$tmp"
        ;;
esac
