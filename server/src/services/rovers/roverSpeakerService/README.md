# Rover speaker sources

Rover speaker inputs live under `sources/`. One worker owns the decoders, rover synthesis queues, mixer, and publishers. The web thread owns permissions and sends playback commands and gain settings. Shared TTS providers and PCM synthesis live in `ttsService` for rover and PTZ playback.

Attach a source to a connected rover with `attach(roverId, source)`. The mixer calls `source.readFrame(now)` on the existing publisher's 10 ms cadence. Return a Buffer containing up to 960 bytes of signed 16-bit little-endian mono PCM at 48 kHz, or return nothing when idle. The final short frame is padded automatically. Never wait for I/O in this callback.

Keep conversion and playback policy in the source. When decoding a file, let stream backpressure pace the producer. With live input, bound the queue and discard stale data. The mixer sums available frames, applies peak protection and publishes one stream per rover.

Declare a mixer channel in the source module with `registerSourceChannel({ id, label, defaultGainDb })` and pass its returned ID as the source's `channel`. Use a stable ID so saved gains survive updates. Load the source module when the server starts so its control appears before anyone plays audio. The admin UI renders the registered catalog. An unassigned source mixes at unity. TTS and mic use a downward-only streaming limiter. File playback measures mono integrated loudness and true peak before decoding with a fixed gain. The server then applies each channel’s −12 to +12 dB admin gain and separate mute before summing. A final peak limiter leaves 3 dB of headroom and releases smoothly across frames. Channel settings are saved in `speaker-source-gains.json` in the server data directory. Rover speaker volume applies locally after playback decoding.

The returned function detaches the source. Define `close()` to stop any producers and release resources when detached or when the rover goes away. See [chargeComplete.js](sources/chargeComplete.js) for a file-backed cue that can play alongside speech and forwarding.
