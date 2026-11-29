#!/usr/bin/env bash
set -euo pipefail
dnf install -y --setopt=install_weak_deps=False espeak

install_dir=/usr/local/lib/roverd/tts/espeak
install -d "$install_dir"
# Use selectable voice file IDs and exclude voices requiring an external MBROLA database.
espeak --voices | awk 'NR > 1 && $5 !~ /^(mb\/|mbrola\/|!v\/)/ && NF >= 5 { print $5 }' > "$install_dir/voices.txt"
# Classic eSpeak enumerates its bundled variants through this selector.
espeak --voices=variant | awk 'NR > 1 && $5 ~ /^!v\// { sub(/^!v\//, "", $5); print $5 }' > "$install_dir/variants.txt"
