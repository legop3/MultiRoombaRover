#!/usr/bin/env bash
set -euo pipefail

revision=b74b253805c5a4622ca1c9f3af154afc458f3ac0
assets_sha256=193857d71d000d56803fd6a90d8941b02fea56484d075324a41b61130103a9dd
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/outspoken
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

dnf install -y --setopt=install_weak_deps=False curl gzip tar unzip python3
curl -fsSL --retry 3 "https://codeload.github.com/devinprater/retro-tts-pack/tar.gz/$revision" |
  tar -xz -C "$work_dir" --strip-components=1
curl -fsSL --retry 3 'https://dectalk.nu/Software%20and%20Manuals/Software/Apple/outspoken.zip' \
  -o "$work_dir/outspoken.zip"
printf '%s  %s\n' "$assets_sha256" "$work_dir/outspoken.zip" | sha256sum --check --strict
unzip -q "$work_dir/outspoken.zip" 'outspoken/macintalk3/*' 'outspoken/voices/*' -d "$work_dir"
install -d "$install_dir/engine" "$install_dir/assets" "$install_dir/licenses"
cp -r "$work_dir/outspoken/." "$install_dir/assets/"
install -m644 "$work_dir/app/src/retro_tts/engines/outspoken/"{macintalk3,numwords,osp,ospaudio,voices}.py "$install_dir/engine/"
# Pump one Sound Manager callback at a time so the first PCM buffer is
# forwarded while the emulator is still rendering later buffers.
sed -i 's/run_callbacks(max_rounds=8)/run_callbacks(max_rounds=1)/' "$install_dir/engine/macintalk3.py"
install -m644 "$work_dir/lib/libosp_host.x86_64.so" "$install_dir/engine/libosp_host.so"
install -m644 "$work_dir/licenses/outspoken/"{LICENSE,THIRD_PARTY_LICENSES.md} "$install_dir/licenses/"
install -m644 "$provider_dir/worker.py" "$install_dir/"
python3 "$install_dir/worker.py" --voices > "$install_dir/voices.txt"
for voice in Ralph Zarvox; do
  if ! grep -Fxq "$voice" "$install_dir/voices.txt"; then
    printf 'OutSpoken failed to synthesize with %s\n' "$voice" >&2
    exit 1
  fi
done
