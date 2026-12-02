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


Fleet Management supports one custom profile per category, saved at `/etc/roverd/profiles/<category>/custom/profile.yaml`. The installer moves existing custom manifests there. Fleet Management shows shared setup steps and setup/run commands. Copy to custom preserves shared step references; Save and use custom saves the configuration and selects the custom command in one restart. Camera and encoder options belong in these commands, not generic config fields.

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
