#!/usr/bin/env bash
set -euo pipefail
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/pockettts
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

release=v4.0.1
archive=pocket-tts-3.3.0-x86_64-unknown-linux-gnu
sha256=9abff0aa138a804e44052952d8c3bdaae247fb267ca8f4b83fe178897d1a0559
dnf install -y --setopt=install_weak_deps=False curl tar gzip python3
curl -fsSL --retry 3 "https://github.com/kyutai-labs/pocket-tts/releases/download/$release/$archive.tar.gz" -o "$work_dir/package.tar.gz"
printf '%s  %s\n' "$sha256" "$work_dir/package.tar.gz" | sha256sum --check --strict
tar -xzf "$work_dir/package.tar.gz" -C "$work_dir"
install -Dm755 "$work_dir/$archive/pocket-tts" "$install_dir/pocket-tts"
install -Dm644 "$work_dir/$archive/LICENSE" "$install_dir/LICENSE"

curl -fsSL --retry 3 \
  https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/a7056f505a4a8ca72d8b5fb1440071d6f1a35739/README.md \
  -o "$install_dir/MODEL_CARD.md"

# Populate the pinned model and built-in voice cache before runtime.
export HF_HOME="$install_dir/cache" RAYON_NUM_THREADS=2
python3 -c 'import json,sys; print(*json.load(open(sys.argv[1])), sep="\n")' "$provider_dir/voices.json" |
while IFS= read -r voice; do
  "$install_dir/pocket-tts" generate --language english_18m_2026-10 \
    --voice "$voice" --output-path - --text 'Speech check.' |
    ffmpeg -nostdin -v error -f wav -ignore_length 1 -i pipe:0 -f null -
done
chown -R multirover:multirover "$HF_HOME"
