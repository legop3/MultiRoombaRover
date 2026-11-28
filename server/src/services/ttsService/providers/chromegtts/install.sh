#!/usr/bin/env bash
set -euo pipefail

version="${GOOGLE_TTS_VERSION:-26.5}"
sha256="${GOOGLE_TTS_SHA256:?GOOGLE_TTS_SHA256 is required}"
asset_root="/opt/roverd/googletts"
tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

dnf install -y --setopt=install_weak_deps=False curl tar unzip xz
curl --fail --location --retry 3 \
  "https://storage.googleapis.com/chromeos-localmirror/distfiles/googletts-${version}.tar.xz" \
  --output "$tmp_dir/googletts.tar.xz"
echo "$sha256  $tmp_dir/googletts.tar.xz" | sha256sum --check --strict
tar -xf "$tmp_dir/googletts.tar.xz" -C "$tmp_dir" en-us-x-multi.zvoice libchrometts_x86_64.so
install -D -m 0644 "$tmp_dir/libchrometts_x86_64.so" "$asset_root/libchrometts.so"
rm -rf "$asset_root/en-us-x-multi-r30"
install -d -m 0755 "$asset_root/en-us-x-multi-r30"
unzip -q "$tmp_dir/en-us-x-multi.zvoice" -d "$asset_root/en-us-x-multi-r30"
install -D -m 0755 "$(dirname "$0")/chromegtts-wav.py" /usr/local/lib/roverd/tts/chromegtts/chromegtts-wav
