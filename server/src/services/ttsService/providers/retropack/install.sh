#!/usr/bin/env bash
set -euo pipefail

revision=b74b253805c5a4622ca1c9f3af154afc458f3ac0
provider_dir="$(cd "$(dirname "$0")" && pwd)"
install_dir=/usr/local/lib/roverd/tts/retropack
work_dir="$(mktemp -d)"
trap 'rm -rf "$work_dir"' EXIT

# cabextract unpacks the L&H TTS3000 cabinets. The i686 runtime lets the
# Panthera host render the Tiger, Leopard, and Lion voices without Wine.
dnf install -y --setopt=install_weak_deps=False \
  curl gzip tar unzip python3 gcc cabextract glibc.i686 libstdc++.i686 sqlite-libs.i686
curl -fsSL --retry 3 "https://codeload.github.com/devinprater/retro-tts-pack/tar.gz/$revision" |
  tar -xz -C "$work_dir" --strip-components=1

# The downloader verifies every archive and member against pinned SHA-256
# sums. It exits nonzero when any source fails (the Amiga Narrator mirror is
# gone), so check the assets of the engines this provider exposes instead.
python3 "$work_dir/download-assets.py" "$work_dir/assets" || true
for asset in smoothtalker/engine.bin monologue/FB_SPCH.DLL prose2000/v3.4.1__2000__0.u21 \
  doubletalkpc/doubletalkpc.bin softvoice/tibase32.dll echotalk/textalker.obj.bin \
  mssam/Sam.spd sapi4/sam.vce onecore/M1033Mark.INI lhtts/TTSMGR32.DLL panthera/tiger_host \
  outspoken/outspoken-roms tigerspeech/tigerspeech-data leopardspeech/leopardspeech-data \
  lionspeech/lionspeech-data; do
  if [[ ! -e "$work_dir/assets/$asset" ]]; then
    printf 'Retro TTS pack asset is missing: %s\n' "$asset" >&2
    exit 1
  fi
done

# The pack installer builds the native engines and copies everything into the
# install directory. Its Speech Dispatcher and systemd files land in the
# throwaway home; the module configs there supply the voice catalog below.
HOME="$work_dir/home" RETRO_TTS_INSTALL_DIR="$install_dir" sh "$work_dir/install.sh" --no-download-assets
# Monolog loads its emulator tables from the same directory as its DLLs.
cp "$install_dir/app/src/retro_tts/engines/monologue/bin/"*.json "$install_dir/assets/monologue/"
# Only x86_64 native hosts are used, and WinTalker would need Wine.
rm -rf "$install_dir/assets/"{panthera-aarch64,wintalker,amiganarrator} \
  "$install_dir/bin/"{wintalker_cli.exe,wintalker_cli.exe.so,leopard_client,leopard_host.exe,panthera_host.exe,sd_retro_generic.x86_64,retro-tts-client} \
  "$install_dir/lib/"*.aarch64.so
install -m755 "$provider_dir/worker" "$install_dir/worker"
install -m644 "$provider_dir/worker.py" "$install_dir/worker.py"
# Downloaded members are written owner-only; the runtime user must read them.
chmod -R a+rX "$install_dir"

# Advertise only voices that produce audio, and only controls that change it.
"$install_dir/worker" --catalog "$work_dir/home/.config/speech-dispatcher/modules" > "$install_dir/catalog.json"
python3 - "$install_dir/catalog.json" <<'EOF'
import json, sys
catalog = json.load(open(sys.argv[1]))
expected = {"sam", "sapi4", "truevoice", "stspeech", "smoothtalker", "monologue", "prose2000", "doubletalkpc", "bestspeech",
            "softvoice", "echotalk", "mssam", "onecore", "lhtts", "outspoken",
            "tigerspeech", "leopardspeech", "lionspeech"}
missing = sorted(engine for engine in expected if not catalog.get(engine, {}).get("voices"))
if missing:
    sys.exit(f"Retro TTS pack engines produced no audio: {', '.join(missing)}")
EOF
