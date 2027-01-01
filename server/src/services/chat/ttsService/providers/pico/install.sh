#!/usr/bin/env bash
set -euo pipefail
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/pico
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
revision=d8b91f3d9d524c30f6fe8098ea7a0a638c889cf9

dnf install -y --setopt=install_weak_deps=False gcc gcc-c++ make git autoconf automake libtool
git -C "$work_dir" init -q
git -C "$work_dir" fetch -q --depth 1 https://github.com/gmn/nanotts.git "$revision"
git -C "$work_dir" checkout -q --detach FETCH_HEAD
# The nanotts Makefile replaces CFLAGS before configuring the bundled SVOX
# Pico library, so build the library first. Its C predates GCC 14's stricter
# pointer-type checks.
(cd "$work_dir/svoxpico" && ./autogen.sh &&
  CFLAGS='-O2 -Wno-error=incompatible-pointer-types' ./configure --host x86_64 && make -j4)
make -C "$work_dir" noalsa
install -d "$install_dir/lang"
install -m755 "$work_dir/nanotts" "$install_dir/"
install -m644 "$work_dir/lang/"*.bin "$install_dir/lang/"
install -m644 "$work_dir/LICENSE" "$install_dir/"
install -m755 "$provider_dir/stream" "$install_dir/"
for voice in en-US en-GB de-DE es-ES fr-FR it-IT; do
  printf 'Test speech.' | "$install_dir/stream" "$voice" 1 1 |
    ffmpeg -nostdin -v error -f wav -ignore_length 1 -i pipe:0 -f null -
done
