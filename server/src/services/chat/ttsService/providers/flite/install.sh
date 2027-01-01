#!/usr/bin/env bash
set -euo pipefail
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/flite
dnf install -y --setopt=install_weak_deps=False gcc flite-devel curl
install -d "$install_dir/voices"
cc -O2 "$provider_dir/stream.c" -o "$install_dir/stream" \
  -lflite_cmu_us_kal -lflite_cmu_us_kal16 -lflite_cmu_us_awb -lflite_cmu_us_rms -lflite_cmu_us_slt \
  -lflite_cmu_indic_lang -lflite_cmu_indic_lex -lflite_usenglish -lflite_cmulex -lflite -lm
# The additional CMU voices are packed voice files loaded at runtime.
# festvox.org serves no HTTPS; the checksum list pins each file.
awk '{ print $2 }' "$provider_dir/voices.sha256" |
  sed 's|^|http://www.festvox.org/flite/packed/flite-2.1/voices/|' |
  (cd "$install_dir/voices" && xargs -P 8 -n 1 curl -fsSLO --retry 3)
(cd "$install_dir/voices" && sha256sum --check --strict --quiet "$provider_dir/voices.sha256")
chmod -R a+rX "$install_dir"
# Exercise every advertised voice through the same pipe contract used at runtime.
voices=(kal kal16 awb rms slt)
mapfile -t -O 5 voices < <(awk '{ sub(/\.flitevox$/, "", $2); print $2 }' "$provider_dir/voices.sha256")
for voice in "${voices[@]}"; do
  "$install_dir/stream" "$voice" "Test speech." |
    ffmpeg -nostdin -v error -f wav -i pipe:0 -f null -
done
