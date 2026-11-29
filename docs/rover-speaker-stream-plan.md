# Unified rover speaker stream

Each rover subscribes to one continuous Opus speaker stream from the server. The server mixes forwarded audio, TTS, horn, and any application sounds sent to that rover's speaker. The rover plays the stream and applies its own speaker volume. A custom rover needs one audio receiver and one volume control to support all of these features.

Implement this as a clean cutover on the test branch. Update the server, web UI, and roverd together, and remove the old rover playback paths in the same change.

## Streaming baseline

Use the current server-to-rover TTS stream as the baseline once it has held up under normal use over a sustained run. Carry over the settings that passed that run, including publisher framing and pacing, Opus encoding, MediaMTX transport, GStreamer jitter buffering, ALSA playback timing, and reconnect behavior.

Feed the mixed PCM into that publisher in place of TTS-only PCM, publish it at the speaker URL, and route the existing receiver to the single speaker output. Keep transport and buffer tuning out of the cutover so playback can be compared against the proven TTS setup.

## Server

- Extract the live publisher and 10 ms send cadence from the TTS service into a per-rover speaker service. Publish one mono Opus track at `/<name>-speaker` and keep it open with silence from the time the rover connects. Each rover owns its publisher, mixer, source state, and recovery. A disconnected or stalled publisher must release its resources without blocking other rovers.
- Mix sources on each send tick. A source supplies the samples it has ready and contributes silence when idle. Keep live forwarding buffers bounded and discard stale forwarded audio after a stall. Preserve the existing measured low-latency publisher framing.
- Keep TTS synthesis, provider options, and limiting in the TTS service. Feed its PCM into the speaker mixer. Preserve one utterance at a time per rover, per-socket interruption of the sender's own speech, and concurrent playback across rovers. Keep the existing PTZ playback destination and shared synthesis path.
- Replace the forwarding worker with the smaller input path described below.
- Move the user-controlled horn synthesizer to the server. Preserve waveform and frequency options, timeout and repeat behavior, permissions, and stop handling. Horn should be able to start while TTS and forwarding are active.
- Sum in a format with headroom and apply peak protection after mixing, before encoding. Keep relative source balance in the server mix. The mixer adds no separate playback buffer or lookahead.

## Simplify audio forwarding

The current worker owns a per-rover FIFO, a keepalive file descriptor, an RTSP publisher, and a separate FFmpeg silence writer. Starting a browser microphone session stops that worker so the browser can publish to the same path over WHIP. This couples microphone ownership, upload playback, idle silence, and the rover's subscription.

- Remove the FIFO, keepalive descriptor, silence writer, standalone Opus publisher, and their startup, handoff, and restart code. The speaker service owns idle silence and the rover subscription throughout.
- Keep browser WHIP as a server-side input. Give it an authorized ingest path distinct from the rover's speaker path. Decode the active microphone stream to PCM and attach it to the mixer as a live source. Revoke or detach it when its session ends without disturbing speaker playback.
- Decode uploads into the same source interface and keep the existing mic/upload replacement rules. Preserve upload limits, driver permissions, ownership, muting, and cleanup on turn changes or disconnects. Consolidate active-input lifecycle so these events stop the owned input through one path.
- Move charge-complete playback out of forwarding and into a server cue source. It can submit audio through the mixer without replacing an active microphone or upload.
- Verify mic-to-speaker latency and upload transitions separately from TTS. Starting or stopping forwarding must leave the speaker subscription open and the horn and TTS sources running.

## Adding audio sources

- Keep horn, TTS, forwarding, and future sources in their own modules. Each module attaches a source to the target rover's speaker session through the same small interface. Rewrite source-specific behavior in its owning module only when that behavior needs to change.
- Give every source the same input format to the mixer: mono PCM at 16 kHz in 10 ms frames. Convert other formats in the source module, using shared conversion code where it fits. The mixer's frame read is synchronous and nonblocking. A source that has no frame ready contributes silence.
- Let each source own its producer, permissions, gain, and playback policy. A live source can discard stale frames while an utterance or cue can retain its order and honor backpressure. Bound buffering in either case. The mixer owns frame timing, summing, peak protection, and publishing, with no branches for individual source types.
- Return a handle when attaching a source so its owner can stop or detach it. Closing a rover session also closes its attached sources and releases their resources. Errors or slow production in one source must leave the other sources and other rovers running.
- Document the interface beside the speaker service with a small example of adding a source. Use the charge-complete cue as the first example of adding audio through the interface without changing the mixer, transport, or rover.

## Rover and protocol

- Use `media.audioPlayback.streamUrl` for the speaker stream, normally `rtsp://<server>:8554/<name>-speaker`. Replace the separate forwarding URL and TTS stream advertisement. Update stream authorization for the new path and document the Opus track, RTSP transport, startup, reconnect behavior, and volume command in the rover protocol. Keep microphone capture as an independent upstream path.
- Consolidate to one playback profile using the GStreamer receiver and bounded jitter settings from the streaming baseline.
- Replace per-source rover gain commands with one speaker volume command. The server and UI keep the per-rover setting and send it when changed and on reconnect. Define mute and the supported range in the protocol. The rover maps the requested level to its hardware or software volume control and acknowledges the command.
- In roverd, replace the TTS, forwarding, and horn ALSA playback routes with one speaker route. Remove the standalone TTS receiver profile, the local user-controlled horn synthesizer, and old per-source playback configuration and UI controls. Keep horn controls in the UI and route their actions to the server synthesizer.
- Treat app-triggered docking tones and explicit song commands separately from the user-controlled horn. They currently use the Roomba's built-in beeper. Move any cues intended to come out of the shared speaker to the server mix, and document the scope of firmware-generated sounds.

## Test branch acceptance

- Use a fresh server and rover deployment to verify one speaker subscription from idle through playback. Confirm that a client implementing only the documented speaker stream and volume command gets horn, speech, and forwarding.
- Try simultaneous forwarding, horn, and TTS. Check horn start and stop, TTS queue ownership, the loud DECtalk sequence, post-mix clipping, and rover volume and mute. Run the same mix on two rovers at once and disconnect one during playback.
- Measure idle and active server CPU with a representative rover count. Compare time to first audio and gaps against the current setup. Include headlight and laser toggles during playback, jitter and packet loss past the previous failure window, a sustained run for delay accumulation, and recovery after a connection outage.
- Confirm that the rover reconnects to the live stream, that microphone capture and PTZ TTS still work, and that the old horn process and separate rover playback streams are gone.
