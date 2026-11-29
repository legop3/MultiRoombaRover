#!/usr/bin/env bash
set -euo pipefail

version=0.1.0
# SHA-256 of the official linux-x64 release archive (also listed in the
# release's SHA256SUMS). The archive bundles voice data converted from original
# proprietary voice files; it is fetched here, never vendored in this repo, and
# upstream's licensing notice (archive README) is kept in the install dir.
sha256=1aedbe0f32e1e3c75b51fccd00b85bb14dc941a1d237a013e40590051869dab8
install_dir=/usr/local/lib/roverd/tts/opensapi4
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

dnf install -y --setopt=install_weak_deps=False curl tar
curl -fsSL -o "$work_dir/opensapi4.tar.gz" \
  "https://github.com/phyce/OpenSAPI4/releases/download/v${version}/opensapi4-v${version}-linux-x64.tar.gz"
echo "$sha256  $work_dir/opensapi4.tar.gz" | sha256sum --check --strict
tar -xzf "$work_dir/opensapi4.tar.gz" -C "$work_dir"

package="$work_dir/opensapi4-v${version}-linux-x64"
install -D -m 0755 "$package/opensapi4" "$install_dir/opensapi4"
cp -a "$package/voices" "$install_dir/voices"
install -D -m 0644 "$package/README.md" "$install_dir/README.md"

"$install_dir/opensapi4" speak -voice Sam -untagged \
  -output "$work_dir/check.wav" -- "SAPI 4 speech check."
ffmpeg -nostdin -v error -f wav -ignore_length 1 -i "$work_dir/check.wav" -f null -
