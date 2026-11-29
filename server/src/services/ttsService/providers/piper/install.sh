#!/usr/bin/env bash
set -euo pipefail
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/piper
revision=7d1912925c997866f80a3948d2122926c87a6058

dnf install -y --setopt=install_weak_deps=False python3 python3-pip curl
install -Dm644 "$provider_dir/worker.py" "$install_dir/worker.py"
install -Dm644 "$provider_dir/voices.json" "$install_dir/voices.json"
install -d "$install_dir/voices"
python3 -m venv "$install_dir/venv"
"$install_dir/venv/bin/pip" install --no-cache-dir 'piper-tts==1.8.0'
python3 -c 'import json,sys; print(*json.load(open(sys.argv[1])).values(), sep="\n")' "$install_dir/voices.json" |
while IFS= read -r path; do
  IFS=/ read -r _ locale speaker quality <<< "$path"
  name="$locale-$speaker-$quality"
  url="https://huggingface.co/rhasspy/piper-voices/resolve/$revision/$path"
  for file in "$name.onnx" "$name.onnx.json" MODEL_CARD; do
    target="$install_dir/voices/${path//\//-}.${file#"$name."}"
    curl -fLSs --retry 3 "$url/$file" -o "$target"
  done
done
(cd "$install_dir/voices" && sha256sum --check --strict "$provider_dir/models.sha256")
printf '%s\n' '{"voice":"Lessac (US English)","text":"Speech check."}' |
  "$install_dir/venv/bin/python" "$install_dir/worker.py" |
  python3 -c 'import json,sys; kinds = {json.loads(line)["type"] for line in sys.stdin}; sys.exit(kinds != {"format", "audio", "done"})'
