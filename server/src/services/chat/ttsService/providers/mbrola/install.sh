#!/usr/bin/env bash
set -euo pipefail
install_dir=/usr/local/lib/roverd/tts/mbrola
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
engine_revision=274dead162f2826dc38c208fba92efeddb724c33
voices_revision=fe05a0ccef6a941207fd6aaad0b31294a1f93a51

dnf install -y --setopt=install_weak_deps=False gcc make git espeak
git -C "$work_dir" init -q engine
git -C "$work_dir/engine" fetch -q --depth 1 https://github.com/numediart/MBROLA.git "$engine_revision"
git -C "$work_dir/engine" checkout -q --detach FETCH_HEAD
make -C "$work_dir/engine"
install -d "$install_dir/bin" "$install_dir/espeak-data/mbrola" "$install_dir/licenses"
install -m755 "$work_dir/engine/Bin/mbrola" "$install_dir/bin/"
install -m644 "$work_dir/engine/LICENSE" "$install_dir/licenses/MBROLA-LICENSE"

# eSpeak ships MBROLA voice definitions; fetch the diphone databases they name.
# Its "-en" variants read English through a foreign database.
espeak --voices=mb | awk 'NR > 1 { sub(/^mb\//, "", $5); print $5 }' > "$work_dir/voices.txt"
sed -E 's/^mb-([a-z]+[0-9]+).*/\1/' "$work_dir/voices.txt" | sort -u > "$work_dir/databases.txt"
git -C "$work_dir" init -q voices
git -C "$work_dir/voices" remote add origin https://github.com/numediart/MBROLA-voices.git
git -C "$work_dir/voices" sparse-checkout set --no-cone $(sed 's|^|data/|' "$work_dir/databases.txt")
git -C "$work_dir/voices" fetch -q --depth 1 --filter=blob:none origin "$voices_revision"
git -C "$work_dir/voices" checkout -q --detach FETCH_HEAD
while IFS= read -r database; do
  source="$work_dir/voices/data/$database"
  # Upstream has no database for every eSpeak definition.
  [[ -f "$source/$database" ]] || continue
  install -m644 "$source/$database" "$install_dir/espeak-data/mbrola/"
  install -d "$install_dir/licenses/$database"
  find "$source" -maxdepth 1 -iname '*.txt' -exec install -m644 {} "$install_dir/licenses/$database/" \;
done < "$work_dir/databases.txt"

# A private eSpeak data directory adds these databases without touching the
# system eSpeak installation. eSpeak starts the mbrola binary from PATH.
for entry in /usr/share/espeak-data/*; do
  [[ "$(basename "$entry")" == mbrola ]] || ln -sfn "$entry" "$install_dir/espeak-data/"
done
# Advertise only voice definitions that render through the runtime path.
# eSpeak silently falls back to its own synthesizer when a database is
# missing, so also require the database file.
while IFS= read -r voice; do
  database="$(sed -E 's/^mb-([a-z]+[0-9]+).*/\1/' <<< "$voice")"
  [[ -f "$install_dir/espeak-data/mbrola/$database" ]] || continue
  if ESPEAK_DATA_PATH="$install_dir" PATH="$install_dir/bin:$PATH" \
    espeak --stdout -v "$voice" 'Test speech.' 2>/dev/null |
    ffmpeg -nostdin -v error -f wav -i pipe:0 -f null - 2>/dev/null; then
    printf '%s\n' "$voice"
  fi
done < "$work_dir/voices.txt" > "$install_dir/voices.txt"
grep -Fxq mb-us1 "$install_dir/voices.txt"
