#!/usr/bin/env bash
set -euo pipefail

version=26.5
sha256=6a9eae6726871788da52e767dad964a1c83e7feb7e7dbac508a2574a2345ac24
asset_root="/usr/local/lib/roverd/tts/chromegtts"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

dnf install -y --setopt=install_weak_deps=False curl tar unzip xz libcxx libcxxabi util-linux
curl --fail --location --retry 3 \
  "https://storage.googleapis.com/chromeos-localmirror/distfiles/googletts-${version}.tar.xz" \
  --output "$tmp_dir/googletts.tar.xz"
echo "$sha256  $tmp_dir/googletts.tar.xz" | sha256sum --check --strict
tar -xf "$tmp_dir/googletts.tar.xz" -C "$tmp_dir" en-us-x-multi.zvoice libchrometts_x86_64.so
install -D -m 0644 "$tmp_dir/libchrometts_x86_64.so" "$asset_root/libchrometts.so"
rm -rf "$asset_root/en-us-x-multi-r30"
install -d -m 0755 "$asset_root/en-us-x-multi-r30"
unzip -q "$tmp_dir/en-us-x-multi.zvoice" -d "$asset_root/en-us-x-multi-r30"
chmod -R a+rX "$asset_root"
install -D -m 0755 "$(dirname "$0")/chromegtts-wav.py" /usr/local/lib/roverd/tts/chromegtts/chromegtts-wav

# Use the runtime account and streaming output to catch model permissions
# and pipe failures before the image can ship.
runuser -u multirover -- /usr/local/lib/roverd/tts/chromegtts/chromegtts-wav \
  --text "Test speech." --output - |
  ffmpeg -nostdin -v error -f wav -i pipe:0 -f null -
