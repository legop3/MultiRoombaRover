#!/usr/bin/env bash
set -euo pipefail
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/sam
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
revision=a7b36efac730957b59471a42a45fd779f94d77dd

dnf install -y --setopt=install_weak_deps=False gcc git
git -C "$work_dir" init -q
git -C "$work_dir" fetch -q --depth 1 https://github.com/s-macke/SAM.git "$revision"
git -C "$work_dir" checkout -q --detach FETCH_HEAD
install -d "$install_dir"
install -m644 "$work_dir/README.md" "$install_dir/UPSTREAM.md"
# The upstream renderer allocates ten seconds of samples. Stop before it
# writes past that buffer at extreme speed and phoneme settings.
sed -i '/buffer\[bufferpos\/50 + k\] =/i\        if (bufferpos / 50 + k >= 22050 * 10) exit(1); else' "$work_dir/src/render.c"
sed -i '/buffer\[bufferpos\/50\] =/i\                if (bufferpos / 50 >= 22050 * 10) exit(1);' "$work_dir/src/render.c"
cc -O2 -fcommon -I"$work_dir/src" "$provider_dir/render.c" \
  "$work_dir"/src/{reciter,sam,render,debug}.c -o "$install_dir/render"
"$install_dir/render" 72 64 128 128 text 'Speech check.' |
  ffmpeg -nostdin -v error -f s16le -ar 22050 -ac 1 -i pipe:0 -f null -
