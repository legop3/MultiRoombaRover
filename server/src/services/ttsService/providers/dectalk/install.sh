#!/usr/bin/env bash
set -euo pipefail

# DECtalk ships no prebuilt Linux release; build the pinned source and install
# just what `say` needs. See LICENCE (proprietary; source shared upstream).
revision=986ea12ec8dac85881394d7bd7daf1f1d5098b9a
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/dectalk
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

dnf install -y --setopt=install_weak_deps=False \
  autoconf automake gcc make git alsa-lib-devel pulseaudio-libs-devel

git -C "$work_dir" init -q
git -C "$work_dir" fetch -q --depth 1 https://github.com/dectalk/dectalk.git "$revision"
git -C "$work_dir" checkout -q --detach FETCH_HEAD

( cd "$work_dir/src" && ./autogen.sh >/dev/null && ./configure >/dev/null && make -j"$(nproc)" >/dev/null )

install -D -m 0755 "$work_dir/dist/say" "$install_dir/say"
cp -a "$work_dir/dist/lib" "$install_dir/lib"
cp -a "$work_dir/dist/dic" "$install_dir/dic"
install -D -m 0644 "$work_dir/dist/DECtalk.conf" "$install_dir/DECtalk.conf"
install -D -m 0644 "$work_dir/LICENCE" "$install_dir/LICENCE"
install -D -m 0755 "$provider_dir/say-wav.sh" "$install_dir/say-wav"
install -D -m 0644 "$provider_dir/moonbase.js" "$install_dir/moonbase.js"

"$install_dir/say-wav" p 11025hz off "DECtalk speech check." |
  ffmpeg -nostdin -v error -f wav -ignore_length 1 -i pipe:0 -f null -
