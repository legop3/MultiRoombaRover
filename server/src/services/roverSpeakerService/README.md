# Rover speaker sources

Rover speaker inputs live under `sources/`. Shared TTS providers and PCM synthesis live in `ttsService` for rover and PTZ playback.

Attach a source to a connected rover with `attach(roverId, source)`. The mixer calls `source.readFrame(now)` on the existing publisher's 10 ms cadence. Return a Buffer containing up to 320 bytes of signed 16-bit little-endian mono PCM at 16 kHz, or return nothing when idle. The final short frame is padded automatically. Never wait for I/O in this callback.

Keep conversion and playback policy in the source. When decoding a file, let stream backpressure pace the producer. With live input, bound the queue and discard stale data. The mixer sums available frames, applies peak protection and publishes one stream per rover.

Declare a mixer channel in the source module with `registerSourceChannel({ id, label, defaultGain })` and pass its returned ID as the source's `channel`. Use a stable ID so saved gains survive updates. Load the source module when the server starts so its control appears before anyone plays audio. The admin UI renders the registered catalog. An unassigned source mixes at unity. The server applies source gains before summing and peak protection and saves them in `speaker-source-gains.json` in its data directory. Rover speaker volume applies locally after playback decoding.

The returned function detaches the source. Define `close()` to stop any producers and release resources when detached or when the rover goes away. See [chargeComplete.js](sources/chargeComplete.js) for a file-backed cue that can play alongside speech and forwarding.
