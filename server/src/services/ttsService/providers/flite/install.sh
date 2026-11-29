#!/usr/bin/env bash
set -euo pipefail
dnf install -y --setopt=install_weak_deps=False gcc flite-devel
install -d /usr/local/lib/roverd/tts/flite
cc -O2 "$(dirname "$0")/stream.c" -o /usr/local/lib/roverd/tts/flite/stream \
  -lflite_cmu_us_kal -lflite_cmu_us_kal16 -lflite_cmu_us_awb -lflite_cmu_us_rms -lflite_cmu_us_slt -lflite_usenglish -lflite_cmulex -lflite -lm
# Exercise every advertised voice through the same pipe contract used at runtime.
for voice in kal kal16 awb rms slt; do
  /usr/local/lib/roverd/tts/flite/stream "$voice" "Test speech." |
    ffmpeg -nostdin -v error -f wav -i pipe:0 -f null -
done
