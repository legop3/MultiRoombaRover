#!/usr/bin/env bash
set -euo pipefail
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/gnuspeech
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT
revision=f62e8b88eeeb3fa7e51ac138d561c3061a4a415f

dnf install -y --setopt=install_weak_deps=False gcc-c++ cmake make git
git -C "$work_dir" init -q
git -C "$work_dir" fetch -q --depth 1 https://github.com/mym-br/gnuspeech_sa.git "$revision"
git -C "$work_dir" checkout -q --detach FETCH_HEAD
sed -i 's/ -march=native//' "$work_dir/CMakeLists.txt"
# The program links the engine's shared library; load it from beside the binary.
cmake -S "$work_dir" -B "$work_dir/build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_BUILD_RPATH='$ORIGIN'
cmake --build "$work_dir/build" --parallel 4 --target gnuspeech_sa
install -d "$install_dir/data"
install -m755 "$work_dir/build/gnuspeech_sa" "$work_dir/build/libgnuspeechsa.so.0" "$provider_dir/stream" "$install_dir/"
install -m644 "$work_dir/data/en/"* "$install_dir/data/"
install -m644 "$work_dir/COPYING.txt" "$install_dir/"
for voice in male female large_child small_child baby; do
  "$install_dir/stream" "$voice" 1.0 -4.0 'Test speech.' |
    ffmpeg -nostdin -v error -f wav -i pipe:0 -f null -
done
