#!/usr/bin/env bash
set -euo pipefail
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/ivona
work_dir="$(mktemp -d)"
archive_url='https://archive.org/download/goanimate-voice-archive/IVONA%20Voices'
wineserver_bin=''

cleanup() {
  if [[ -n "$wineserver_bin" ]]; then
    WINEPREFIX="$install_dir/prefix" "$wineserver_bin" -k >/dev/null 2>&1 || true
    if id multirover >/dev/null 2>&1 && [[ -d "$install_dir" ]]; then
      runuser -u multirover -- env WINEPREFIX="$install_dir/prefix" \
        "$wineserver_bin" -k >/dev/null 2>&1 || true
    fi
  fi
  rm -rf "$work_dir"
}
trap cleanup EXIT

# Wine runs the Windows SAPI5 voice installers and their x86 engines. Xvfb is
# needed only while running the installers; synthesis itself is headless.
dnf install -y --setopt=install_weak_deps=False \
  curl findutils python3 wine-common wine-core mingw32-gcc-c++ util-linux xorg-x11-server-Xvfb
wineserver_bin="$(command -v wineserver)"

install -d -m 0755 "$install_dir"
i686-w64-mingw32-g++ -O2 -s -municode -ffunction-sections -fdata-sections \
  -Wl,--gc-sections -static -static-libgcc -static-libstdc++ \
  "$provider_dir/worker.cpp" -o "$install_dir/worker.exe" \
  -lole32 -loleaut32 -luuid
install -m 0755 "$provider_dir/worker" "$install_dir/worker"

# Verify every installer and the patched engine before executing any of them.
download_dir="$work_dir/downloads"
mkdir -p "$download_dir"
download_one() {
  local name="$1"
  local url="$archive_url/$name"
  if [[ "$name" == ivona_sapi5_voice_v1.6.60.dll ]]; then
    url="$archive_url/IVONA_dll/$name"
  fi
  curl -fLSs --retry 5 --retry-delay 2 "$url" -o "$download_dir/$name"
}
export -f download_one
export archive_url download_dir
awk '{print $2}' "$provider_dir/voices.sha256" |
  xargs -P 6 -n 1 bash -c 'download_one "$1"' _
( cd "$download_dir" && sha256sum --check --strict "$provider_dir/voices.sha256" >/dev/null )

export WINEPREFIX="$install_dir/prefix"
export WINEDEBUG=-all
export WINEDLLOVERRIDES='mscoree,mshtml='
unset DISPLAY WAYLAND_DISPLAY WINEARCH
# Keep Wine's prefix creation and all NSIS installers on one Xvfb display.
# Wine services linger briefly after wineboot; closing the display underneath
# them makes the following installer fail with an X BadWindow error.
xvfb-run -a bash -c '
  set -euo pipefail
  wineboot --init
  wineserver -w
  for exe in "$1"/Ivona_Voice_1.6_*_22kHz.exe "$1"/Justin.exe; do
    echo "Installing $(basename "$exe")" >&2
    wine "$exe" /S
    wineserver -w
  done
' _ "$download_dir"
"$wineserver_bin" -k >/dev/null 2>&1 || true

voice_root="$WINEPREFIX/drive_c/Program Files (x86)/IVONA/IVONA 2 Voice"
engine_dll="$voice_root/x86/ivona_sapi5_voice_v1.6.60.dll"
if [[ ! -f "$engine_dll" ]]; then
  echo "IVONA installer did not create the expected engine at $engine_dll" >&2
  exit 1
fi
install -m 0644 "$download_dir/ivona_sapi5_voice_v1.6.60.dll" "$engine_dll"
# The archive's patched 1.6.60 engine changes a 9-byte sequence in the signed
# 64-bit division helper used by its license check. Justin.exe installs the
# newer 1.6.70 engine, so apply the identical patch after verifying its bytes.
engine_dll_70="$voice_root/x86/ivona_sapi5_voice_v1.6.70.dll"
if [[ ! -f "$engine_dll_70" ]]; then
  echo "IVONA installer did not create the expected engine at $engine_dll_70" >&2
  exit 1
fi
python3 - "$engine_dll_70" <<'PY'
import sys
from pathlib import Path

path = Path(sys.argv[1])
data = path.read_bytes()
original = bytes.fromhex("8bc64f7507f7daf7d883da00")
patched = bytes.fromhex("8bc64fb8ff00000090909090")
if data.count(patched) == 1 and data.count(original) == 0:
    sys.exit(0)
if data.count(original) != 1 or data.count(patched) != 0:
    sys.exit(f"Unexpected IVONA 1.6.70 engine code in {path}")
path.write_bytes(data.replace(original, patched))
PY
install -m 0644 "$voice_root/License.txt" "$install_dir/License.txt"
install -m 0644 "$voice_root/acknowledgements.txt" "$install_dir/acknowledgements.txt"

"$install_dir/worker" --list > "$work_dir/voices.raw.json"
python3 - "$work_dir/voices.raw.json" "$work_dir/voices.json" <<'PY'
import json
import re
import sys

raw = json.load(open(sys.argv[1], encoding="utf-8"))
expected = {
    "Amy", "Brian", "Emma", "Eric", "Ivy", "Jennifer", "Joey", "Justin",
    "Kendra", "Kimberly", "Miguel", "Nicole", "Penélope", "Russell", "Salli",
}
entries = {}
for item in raw:
    description = item.get("description", "")
    match = re.match(r"^IVONA 2 (.+?) - (.+?) voice(?: \[.*\])?$", description)
    if match:
        name, detail = match.group(1), match.group(2)
        label = f"{name} ({detail})"
    else:
        name = description.removeprefix("IVONA 2 ").strip()
        label = name
    if not name or name in entries:
        sys.exit(f"Unexpected or duplicate IVONA voice description: {description!r}")
    entries[name] = (label, item["id"])
extra = sorted(entries.keys() - expected)
missing = sorted(expected - entries.keys())
if extra or missing:
    sys.exit(f"IVONA voice catalog mismatch (missing={missing}, unexpected={extra})")
voices = {entries[name][0]: entries[name][1] for name in sorted(entries)}
with open(sys.argv[2], "w", encoding="utf-8") as output:
    json.dump(voices, output, indent=2, ensure_ascii=False)
    output.write("\n")
PY
install -m 0644 "$work_dir/voices.json" "$install_dir/voices.json"
"$wineserver_bin" -k >/dev/null 2>&1 || true

# Only the Wine prefix needs runtime write access; keep the executable, catalog,
# and license files read-only for the service account.
chown -R multirover:multirover "$install_dir/prefix"
chmod -R a+rX "$install_dir"

runuser -u multirover -- python3 - "$install_dir/worker" "$install_dir/voices.json" <<'PY'
import base64
import json
import subprocess
import sys
import time

worker, catalog_path = sys.argv[1], sys.argv[2]
voices = json.load(open(catalog_path, encoding="utf-8"))
proc = subprocess.Popen(
    [worker], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    stderr=subprocess.PIPE, text=True, encoding="utf-8", bufsize=1,
)


def synthesize(label, text, voice_id, check_stream=False):
    proc.stdin.write(json.dumps({"text": text, "voice": voice_id, "rate": 0}) + "\n")
    proc.stdin.flush()
    first_audio = done = None
    total = 0
    while True:
        line = proc.stdout.readline()
        if not line:
            error = proc.stderr.read() if proc.poll() is not None else ""
            sys.exit(f"IVONA worker exited while synthesizing {label}: {error.strip()}")
        message = json.loads(line)
        kind = message.get("type")
        if kind == "error":
            sys.exit(f"IVONA synthesis failed for {label}: {message.get('error')}")
        if kind == "format":
            if (message.get("channels"), message.get("bits"), message.get("sampleRate")) != (1, 16, 22050):
                sys.exit(f"Unexpected IVONA audio format for {label}: {message}")
        elif kind == "audio":
            chunk = base64.b64decode(message["data"])
            if not chunk:
                sys.exit(f"IVONA emitted an empty audio chunk for {label}")
            total += len(chunk)
            if first_audio is None:
                first_audio = time.monotonic()
        elif kind == "done":
            done = time.monotonic()
            break
        else:
            sys.exit(f"Unexpected IVONA worker message for {label}: {message}")
    if not total:
        sys.exit(f"IVONA emitted no audio for {label}")
    if check_stream and (first_audio is None or done - first_audio < 0.05):
        sys.exit("IVONA did not stream audio before synthesis finished")
    return total


default_id = voices[next(iter(voices))]
synthesize("streaming check", "This is a streaming speech check. " * 12, default_id, check_stream=True)
for label, voice_id in voices.items():
    synthesize(label, "Speech check.", voice_id)
proc.stdin.close()
proc.wait(timeout=30)
if proc.returncode != 0:
    sys.exit(f"IVONA worker exited with {proc.returncode}: {proc.stderr.read().strip()}")
print(f"Verified streaming and {len(voices)} IVONA voices")
PY
runuser -u multirover -- env WINEPREFIX="$install_dir/prefix" \
  "$wineserver_bin" -k >/dev/null 2>&1 || true
