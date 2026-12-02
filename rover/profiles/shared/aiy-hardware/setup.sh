#!/usr/bin/env bash
set -eo pipefail
boot=/boot/firmware/config.txt
[[ -f "$boot" ]] || boot=/boot/config.txt
[[ -f "$boot" ]] || { echo 'AIY setup needs a Raspberry Pi boot config.txt' >&2; exit 1; }
changed=0
for setting in dtparam=i2s=on dtoverlay=googlevoicehat-soundcard; do
  if ! grep -Fxq "$setting" "$boot"; then
    # Leave any model-specific section before adding shared HAT settings.
    if [[ "$changed" == 0 ]]; then printf '\n[all]\n' >> "$boot"; fi
    printf '%s\n' "$setting" >> "$boot"
    changed=1
  fi
done
if [[ "$changed" == 1 ]]; then
  echo 'AIY hardware enabled. Reboot the host once before using this sound card.'
fi
