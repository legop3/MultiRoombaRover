# Writing rover media profiles

Bundled profiles live at `rover/profiles/<category>/<id>/profile.yaml`. The categories are `video`, `audioCapture`, and `audioPlayback`. Each manifest has these fields:

- `id`: lowercase letters, digits, underscores, or hyphens; `custom` is reserved.
- `name` and `description`: displayed in Fleet Management.
- `setupSteps`: optional ordered list of shared components. Each component lives at `rover/profiles/shared/<name>/setup.sh`.
- `setup`: optional Bash command run after the shared steps, safe to repeat at every roverd startup.
- `run`: Bash command that stays running to stream media.
- `inputDevice`: optional capture profile override for the physical ALSA input.
- `speaker`: optional playback profile override with `device`, `mixerCard`, `sampleRate`, and `channels`. Startup and live volume both use this mixer card.

Put profile-specific files beside the manifest and reference them with `$ROVER_PROFILE_PACKAGE`. Bash arrays and pipelines work. Commands run as root with error and pipeline failure handling, in `/var/lib/roverd/profiles/<category>/<id>`. That directory persists across restarts and updates.

Enabled profiles run setup serially, then stream independently. Setup failure stops only that streamer. Exited run commands retry after two seconds without repeating setup. Shutdown stops the complete process group. Output and status appear in Fleet Management; output buffering is bounded.

## Command variables

Variables are supplied through the environment. Quote expansions normally, for example `"$ROVER_AUDIO_INPUT_DEVICE"`.

| Variables | Meaning |
| --- | --- |
| `ROVER_NAME`, `ROVER_SERVER_HOST` | Identity and server hostname |
| `ROVER_PROFILE_PACKAGE` | Directory containing the profile manifest and its files |
| `ROVER_PROFILE_DIR`, `ROVER_REPO_DIR` | Persistent working directory and checkout |
| `ROVER_VIDEO_PUBLISH_URL`, `ROVER_AUDIO_PUBLISH_URL`, `ROVER_AUDIO_PLAYBACK_URL` | Complete derived RTSP URLs |
| `ROVER_AUDIO_INPUT_DEVICE`, `ROVER_AUDIO_OUTPUT_DEVICE` | Resolved physical ALSA input and output devices |
| `ROVER_AUDIO_OUTPUT_RATE`, `ROVER_AUDIO_OUTPUT_CHANNELS` | Hardware playback format |
| `ROVER_SPEAKER_VOLUME`, `ROVER_AUDIO_MIXER_CARD` | Saved local speaker volume and ALSA control card |
| `ROVER_VIDEO_BITRATE`, `ROVER_VIDEO_CONTROL` | Video profiles only: saved bitrate in bit/s, and the Unix datagram socket path for live bitrate changes |


Fleet Management supports one custom profile per category, saved at `/etc/roverd/profiles/<category>/custom/profile.yaml`. The installer moves existing custom manifests there. Fleet Management shows shared setup steps and setup/run commands. Copy to custom preserves shared step references; Save and use custom saves the configuration and selects the custom command in one restart. Camera and encoder options belong in these commands, not generic config fields.

## Live video bitrate

A video profile supports live bitrate changes from Fleet Management when its encoder binds a Unix datagram socket at `$ROVER_VIDEO_CONTROL` and applies each `{"bitrate": N}` message to the running encoder. It should start at `$ROVER_VIDEO_BITRATE`, which roverd re-reads at every start so a restarted streamer keeps the last setting. roverd reports an error to the admin when nothing listens on the socket, so profiles without live support keep working unchanged.

The shared `live-h264` component (`rover/profiles/shared/live-h264/live_h264.py`) implements this for Raspberry Pi hardware H.264: it captures from V4L2 or libcamera, encodes with `v4l2h264enc`, writes H.264 to stdout for the usual ffmpeg RTSP republisher, and listens on the control socket. The `v4l2-hw` and `rpicam-live` profiles use it. The Pi encoder accepts the change mid-stream: the new rate applies within about a second and no keyframe is forced. On a Pi Zero, ordinary changes dropped no frames; an 8× cut in one step (2 Mbit/s to 250 kbit/s) made the encoder skip two frames. `rpicam-vid` cannot change bitrate after start, so the `rpicam` profile does not support live changes.

The encoder budgets bits per frame from the configured frame rate, so a camera that delivers fewer frames than requested (many USB webcams halve their frame rate in dim light with automatic exposure) streams proportionally below the target bitrate.

## Audio constraints

Capture profiles open the supplied ALSA input through plug conversion. Playback profiles create their ALSA mixer configuration in the profile directory and scope it to the playback commands. Generic ALSA profiles select physical input/output separately through `audio.inputDevice` and `audio.outputDevice`. Find stable identifiers with `arecord -l` and `aplay -l`.

The output must support a hardware dmix slave with the configured sample rate/channels. Client format conversion uses ALSA plug devices. The bundled speaker profile initializes the local volume control and plays the server’s Opus mix with the established jitter and ALSA buffering.

Select the AIY profile separately for capture and playback. Each uses `hw:CARD=sndrpigooglevoi,DEV=0` regardless of the generic audio settings for that direction. AIY playback uses the HAT mixer card and 16000 Hz mono hardware output. Either AIY profile can enable the HAT overlay. GPIO18/19 are used by I2S. The existing GPIO12 servo requires `dtoverlay=pwm-2chan,pin=12,func=4,pin2=13,func2=4` in an applicable boot-config section. Reboot after overlay changes.

## Verification still required

Implementation has passed local build/syntax checks; live deployment remains unverified:

- Bootstrap, configuration saves, fleet field changes, and update results after reconnection.
- Camera, microphone, simultaneous TTS, horn, browser mic, and audio files, speaker volume and sync groups, and GPIO/serial operation.
- Streamer retries on a brief connection loss and complete child shutdown on config restart. The separate control watchdog reboots after six minutes offline.

Before replacing an old installation, disable its streamer services and remove its roverd-specific host ALSA definitions; system ALSA hooks can still load those definitions.
