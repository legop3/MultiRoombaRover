#!/usr/bin/env bash
set -eo pipefail
have_speaker_plugins() {
  command -v gst-launch-1.0 >/dev/null || return 1
  for element in rtspsrc rtpopusdepay opusdec audioconvert audioresample watchdog alsasink; do
    gst-inspect-1.0 "$element" >/dev/null 2>&1 || return 1
  done
}
if ! have_speaker_plugins || ! command -v aplay >/dev/null || ! command -v amixer >/dev/null; then
  apt-get update && apt-get install -y gstreamer1.0-tools gstreamer1.0-plugins-base \
    gstreamer1.0-plugins-good gstreamer1.0-plugins-bad gstreamer1.0-alsa alsa-utils
fi
# Scope the ALSA configuration to this profile's own processes.
export ALSA_CONFIG_PATH="$ROVER_PROFILE_DIR/asound.conf"
cat > "$ALSA_CONFIG_PATH" <<'ALSA'
</usr/share/alsa/alsa.conf>
pcm.rover_mix {
  type dmix
  ipc_key 70601
  ipc_key_add_uid true
  slave {
    pcm { @func getenv vars [ ROVER_AUDIO_OUTPUT_DEVICE ] default "" }
    format S16_LE
    rate { @func igetenv vars [ ROVER_AUDIO_OUTPUT_RATE ] default 48000 }
    channels { @func igetenv vars [ ROVER_AUDIO_OUTPUT_CHANNELS ] default 2 }
    period_time 0
    period_size 1024
    buffer_size 4096
  }
}
pcm.rover_speaker_volume {
  type softvol
  slave.pcm "rover_mix"
  control {
    name "RoverSpeaker"
    card { @func getenv vars [ ROVER_AUDIO_MIXER_CARD ] default "0" }
  }
  min_dB -60.0
  max_dB 0.0
}
pcm.rover_speaker { type plug slave.pcm "rover_speaker_volume" }
ALSA
# Opening the softvol route creates its control on first boot.
mixer="hw:$ROVER_AUDIO_MIXER_CARD"
if ! head -c 960 /dev/zero | aplay -q -D rover_speaker -t raw -f S16_LE -r 48000 -c 1; then
  echo "Cannot open speaker output $ROVER_AUDIO_OUTPUT_DEVICE ($ROVER_AUDIO_OUTPUT_RATE Hz, $ROVER_AUDIO_OUTPUT_CHANNELS channels) using mixer card $ROVER_AUDIO_MIXER_CARD." >&2
  exit 1
fi
amixer -q -D "$mixer" sset RoverSpeaker "${ROVER_SPEAKER_VOLUME}%"
