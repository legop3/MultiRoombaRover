#!/usr/bin/env bash
set -euo pipefail
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/rsynth
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
revision=6111065823fbf2e51ccb9c8642765cfe0b5c4a84

dnf install -y --setopt=install_weak_deps=False gcc make git autoconf automake libsndfile-devel gdbm-devel alsa-lib-devel
git -C "$work_dir" init -q
git -C "$work_dir" fetch -q --depth 1 https://github.com/rhdunn/rsynth.git "$revision"
git -C "$work_dir" checkout -q --detach FETCH_HEAD
# The fallback pitch contour sums into an uninitialised element, which makes
# monotone output vary between runs and sometimes clip. Start it at zero.
sed -i 's/^\(\s*\)float contour\[3\];/\1float contour[3] = {0};/' "$work_dir/holmes.c"
grep -q 'float contour\[3\] = {0};' "$work_dir/holmes.c"
# No pronunciation dictionary is installed: the letter-to-sound rules give
# rsynth its characteristic robotic delivery.
(cd "$work_dir" && autoreconf -fi && ./configure && make -j4)
install -d "$install_dir"
install -m755 "$work_dir/say" "$provider_dir/stream" "$install_dir/"
install -m644 "$work_dir/COPYING" "$work_dir/COPYING.LIB" "$install_dir/"
for monotone in no yes; do
  printf 'Test speech.' | "$install_dir/stream" 1 133 "$monotone" |
    ffmpeg -nostdin -v error -f wav -ignore_length 1 -i pipe:0 -f null -
done
