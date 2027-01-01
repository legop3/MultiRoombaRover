#!/usr/bin/env bash
set -euo pipefail
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/coqui
release=https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models

dnf install -y --setopt=install_weak_deps=False python3 python3-pip curl bzip2 tar
install -d "$install_dir/models" "$install_dir/archives"
python3 -m venv "$install_dir/venv"
"$install_dir/venv/bin/pip" install --no-cache-dir 'sherpa-onnx==2.0.4'
awk '{ print $2 }' "$provider_dir/models.sha256" | sed "s|^|$release/|" |
  (cd "$install_dir/archives" && xargs -P 4 -n 1 curl -fsSLO --retry 3)
(cd "$install_dir/archives" && sha256sum --check --strict --quiet "$provider_dir/models.sha256")
for archive in "$install_dir/archives/"*.tar.bz2; do
  tar -xjf "$archive" -C "$install_dir/models"
done
rm -rf "$install_dir/archives"
# Conversion scripts in the archives are not needed at runtime.
find "$install_dir/models" -name '*.py' -delete -o -name '*.sh' -delete
install -m644 "$provider_dir/worker.py" "$provider_dir/voices.json" "$install_dir/"
# Every advertised voice must load and produce audio through the worker.
python3 -c 'import json,sys; [print(json.dumps({"voice": v, "text": "Test speech.", "speed": 1})) for v in json.load(open(sys.argv[1]))]' \
  "$install_dir/voices.json" |
  "$install_dir/venv/bin/python" "$install_dir/worker.py" 2>/dev/null |
  python3 -c '
import json, sys
types = [json.loads(line)["type"] for line in sys.stdin]
voices = len(json.load(open(sys.argv[1])))
sys.exit(types.count("done") != voices or "error" in types or "audio" not in types)' "$install_dir/voices.json"
