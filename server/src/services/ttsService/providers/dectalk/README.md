# DECtalk

The classic DECtalk speech synthesizer (90s/00s robotic voice; the engine
behind Moonbase Alpha's chat TTS). Builds the pinned source of
[dectalk/dectalk](https://github.com/dectalk/dectalk). The native helper streams
PCM16 mono WAV from DECtalk's speech-to-memory callback.

Ten built-in voices (Paul default; Harry, Frank, Dennis, Betty, Ursula, Wendy,
Rita, Kit, Val). DECtalk inline `[:...]` commands in text are passed through,
so chat can still drive voice/pitch (`[:np]`, `[:nr]`, `[:dv…]`, pitch/duration
codes, singing) as in Moonbase Alpha.

**WebSpeak presets** (matching https://dectalk.de/webspeak, which runs
DecTalkMini; here the engine is `dectalk/dectalk`, nearly identical):
- `format` **11 kHz** (`11025hz`; default) → PCM16 mono 11025 WAV;
- **8 kHz** (`8000hz`) → PCM16 mono 8000 WAV resampled by FFmpeg as audio arrives;
- **Moonbase Alpha** (`moonbase_alpha`) → 11025 synth, 4× zero-order-hold,
  PCM16 mono 44100 WAV (WebSpeak `improveTheAudio`; `moonbase.js`).
- `phonemes` **on** (default, as on the site) prefixes `[:phone on]` for singing.

Output PCM16 mono 8–48 kHz is resampled to the destination rate by the shared PCM decoder.

**Licensing.** Upstream ships a proprietary FONIX licence ("possession, use, or
copying authorized only pursuant to a valid written license from FONIX or an
authorized sublicensor"); the source was shared publicly but is not relicensed,
and upstream has no SPDX licence. The streaming adapter is this repo's own.
Check FONIX rights before distributing a built image.
