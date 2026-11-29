#!/usr/bin/env bash
set -euo pipefail

revision=4a15f920a44bdaed8d11c76a8cd0bfc6d78ae75c
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/opentv
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

dnf install -y --setopt=install_weak_deps=False git gcc binutils python3
git -C "$work_dir" init -q
git -C "$work_dir" fetch -q --depth 1 https://github.com/RetroBunn/OpenTV.git "$revision"
git -C "$work_dir" checkout -q --detach FETCH_HEAD
bash "$provider_dir/build.sh" "$work_dir" "$work_dir/opentv-stream"
install -D -m 0755 "$work_dir/opentv-stream" "$install_dir/opentv-stream"
install -m 0644 "$work_dir/LICENSE" "$work_dir/NOTICE" "$install_dir/"
"$install_dir/opentv-stream" --voices > "$install_dir/voices.txt"
IFS= read -r voice < "$install_dir/voices.txt"
"$install_dir/opentv-stream" "$voice" "OpenTV speech check." |
  ffmpeg -nostdin -v error -f wav -ignore_length 1 -i pipe:0 -f null -
