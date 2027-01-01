# Adding a TTS provider

Providers run in the Fedora server image. Rover and PTZ playback both consume
the shared speech decoder output. A provider owns its engine, voice assets,
installation steps, and option definitions.

## Register the provider

Create `server/src/services/ttsService/providers/<id>/index.js` and list that
module in `providerDefinitions` in the [TTS service](../index.js).
Export a stable `id`, a human-readable `label`, an `aliases` array containing the
ID, and an `options` array. A module that installs several engines at once can
export an array of providers instead; spread it into `providerDefinitions`, as
the [retro pack](./retropack) does. The browser renders these fields from the catalog.

- A choice field uses `{ id, label, type: 'select', values, default }`, where
  `values` contains strings.
- A numeric field uses `{ id, label, type: 'number', min, max, step, default }`.
  Use `default: null` when an empty input should keep the selected voice's
  native setting.
- A toggle uses `{ id, label, type: 'boolean', default }`.
- Fields can add `help` for a short explanation. Use `byVoice` to override a
  field's bounds or choices by voice. Set `hidden: true` for voices that do
  not support the field.
  The adapter must also handle a saved setting from a different voice.
- An engine with no configurable fields can use `options: []`.

Expose all working speech options supported by the engine and voices installed
in the server image. Omit controls whose sole effect is to change output
volume. Playback volume belongs to the destination’s audio settings. Verify that each advertised control works through the
provider's audio stream, including any voice-specific restrictions. Use the
engine's existing defaults so new controls preserve playback for existing
settings. Engine diagnostics and filesystem operations belong in the adapter.

Implement `createStream({ text, options })` to return a Node subprocess with
piped stdout and stderr. Write audio to stdout and diagnostics to stderr. For an
in-process adapter or warm worker, implement `openAudio({ text, options }, target)`
instead and return a Node readable stream. End the stream on completion and
destroy it with an error on failure. Destroying the returned stream should also
cancel or discard the utterance so it cannot block subsequent requests. An
optional `warm(target)` method prepares destination-specific capacity as soon
as a playback destination is enabled. Pair it with `dispose(target)` to retire
that capacity. A shared engine must support concurrent synthesis and isolated
request cancellation.

Each rover plays one utterance at a time through its own queue. Different
rovers and PTZ must be able to synthesize and play independently, including
when using the same provider. Keep synthesis capacity warm before playback is
requested so the first utterance after silence has no model startup delay.
Interruptions and worker failures must stay local to the affected destination.
Distinguish a stalled engine from a stream paused by playback backpressure.

## Supply audio

Emit mono PCM16 little-endian in a WAV stream at 8–48 kHz. The shared decoder
converts it to the destination PCM rate. For a pipe, the WAV data length can be unspecified
(`0xffffffff`). End-of-stream marks the end of that utterance.

Whenever the engine supports it, emit samples as they are synthesized so
playback can begin before the whole utterance is ready. Prefer a synthesis
callback, incremental API, or streaming stdout. If the engine requires a
complete render, generate it first and feed the result through the same output
interface. Keep any temporary audio private to the job and clean it up on
completion, cancellation, or failure.

## Calibrate loudness

Measure speech at the output of the shared decoder and limiter, using mono
48 kHz PCM for rover playback. Use the default synthesis settings and several phrases with ordinary
speech, a question, and an exclamation. Check the default voice and
representative alternate voices, using text in each voice's language.

Use integrated loudness (LUFS-I) over the combined phrases and the highest
sample peak across the individual phrases. FFmpeg's `ebur128=peak=sample` filter
can report both. The reference is **−23 LUFS-I**, with measured sample peaks at
or below **−3 dBFS**. Set `calibrationGainDb` in the provider module to the
smaller of the gain needed to reach the target and the gain allowed by the
peak ceiling. If a measured alternate voice needs a substantially different
adjustment, set its absolute gain in `voiceCalibrationGainDb` using the voice's
catalog value as the key. The reference applies to server PCM before speaker
volume. Peak-limited voices may measure below the reference.

Recheck the adjusted output whenever the engine or default voice changes.
Apply calibration as a fixed gain as samples arrive and verify the level after
the shared safety limiter. Keep destination volume controls
separate and avoid buffering audio to estimate live loudness.

## Install and check

Put an `install.sh` in the provider directory. In the
[TTS Dockerfile](./Dockerfile), copy an existing provider stage and add its
`COPY` line at the end. Install Fedora dependencies with DNF, pin
upstream versions, and check downloaded assets before installing them. Build in
a temporary directory since the installer sources are mounted read-only.
Install provider-specific artifacts under
`/usr/local/lib/roverd/tts/<id>/`. Make them usable by the unprivileged
`multirover` runtime user and include applicable license notices.

Check that a short request emits decodable audio. For a streaming engine, also
check that it emits audio before synthesis finishes, and that two requests can
run consecutively. The [OpenTV provider](./opentv)
shows a native callback adapter, and the
[Chrome provider](./chromegtts) shows a
warm worker.

Only `/usr/local/lib/roverd/tts/<id>/` is copied into the final image. If the
engine needs system packages at runtime, name them in a `runtime-packages.txt`
beside `install.sh`, and the build installs them there. The installer's own
checks cannot catch a missing entry, because they run where all of its packages
are installed.

Each provider is a separate Docker stage and layer. Changing or adding one
leaves the others cached, and servers download only the changed layers.
Changing the runtime base in the main Dockerfile rebuilds every provider. Edits
to `index.js` and `README.md` rebuild none. Build the image locally with
`docker buildx bake --load`, or one provider with
`docker buildx bake tts --set tts.target=<id> --set tts.output=type=cacheonly`.
