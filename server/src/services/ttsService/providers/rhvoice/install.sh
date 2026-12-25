#!/usr/bin/env bash
set -euo pipefail
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/rhvoice
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
revision=6929324d2f0486dc889aebe4e0a630d9ea30b143

dnf install -y --setopt=install_weak_deps=False gcc gcc-c++ git cmake ninja-build pkgconf-pkg-config boost-devel
git -C "$work_dir" init -q
git -C "$work_dir" fetch -q --depth 1 https://github.com/RHVoice/RHVoice.git "$revision"
git -C "$work_dir" checkout -q --detach FETCH_HEAD
# CMake modules and the selected voice packs are pinned by the checkout.
# Every language and voice pack at this revision.
languages=(Albanian Belarusian Brazilian-Portuguese Croatian Czech English Esperanto Georgian Kyrgyz
  Luxembourgish Macedonian Polish Romanian Russian Serbian Slovak Spanish Tatar Ukrainian Uzbek)
voices=(Leticia-F123 Mateo alan aleksandr aleksandr-hq alena-blr alicja anatol anna arina artemiy
  azamat bdl cezary clb dasha-blr dasha-eng dasha-rus dilnavoz dragana elena evgeniy-eng evgeniy-rus
  hana irina islom jasietka karmela kiko ksp lyubov lyudmila-blr lyudmila-rus magda marianna marija
  mia michal michal-blr michal-rus mikhail mil natalia natan natia nazgul ondro paul pavel radek
  ryhor-blr ryhor-rus seva sevinch slt spomenka suze talgat tatiana timofey umka victoria vitaliy
  vitaliy-ng volodymyr vsevolod yuriy zdenek)
git -C "$work_dir" submodule update --init --recursive --depth 1 --jobs 8 -- \
  cmake/thirdParty/CCache cmake/thirdParty/sanitizers "${languages[@]/#/data/languages/}" "${voices[@]/#/data/voices/}"
cmake -S "$work_dir" -B "$work_dir/build" -G Ninja \
  -DCMAKE_BUILD_TYPE=Release -DCMAKE_INSTALL_PREFIX="$install_dir" -DCMAKE_INSTALL_LIBDIR=lib \
  -DCMAKE_INSTALL_RPATH="$install_dir/lib" -DBUILD_CLIENT=OFF -DBUILD_SERVICE=OFF \
  -DBUILD_TESTS=OFF -DBUILD_UTILS=OFF -DBUILD_SPEECHDISPATCHER_MODULE=OFF \
  -DWITH_DATA=OFF -DWITH_PULSE=OFF -DWITH_LIBAO=OFF -DWITH_PORTAUDIO=OFF
cmake --build "$work_dir/build" --parallel 4
cmake --install "$work_dir/build"
install -d "$install_dir/share/RHVoice/"{languages,voices} "$install_dir/licenses"
for language in "${languages[@]}"; do
  cp -r "$work_dir/data/languages/$language" "$install_dir/share/RHVoice/languages/"
done
for voice in "${voices[@]}"; do
  cp -r "$work_dir/data/voices/$voice" "$install_dir/share/RHVoice/voices/"
  if [[ -d "$work_dir/licenses/voices/$voice" ]]; then
    cp -r "$work_dir/licenses/voices/$voice" "$install_dir/licenses/"
  fi
done
find "$install_dir/share/RHVoice" -name .git -type f -delete
install -m644 "$work_dir/LICENSE.md" "$install_dir/licenses/"
cc -O2 -I"$work_dir/src/include" "$provider_dir/stream.c" -L"$install_dir/lib" \
  -Wl,-rpath,'$ORIGIN/lib' -lRHVoice -o "$install_dir/stream"
"$install_dir/stream" --voices > "$install_dir/voices.txt"
"$install_dir/stream" Alan 1 1 Default text 'Speech check.' |
  ffmpeg -nostdin -v error -f wav -ignore_length 1 -i pipe:0 -f null -
