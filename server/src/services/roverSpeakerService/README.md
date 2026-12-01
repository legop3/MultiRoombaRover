# Rover speaker sources

Attach a source to a connected rover with `attach(roverId, source)`. The mixer calls `source.readFrame(now)` on the existing publisher's 10 ms cadence. Return a Buffer containing up to 320 bytes of signed 16-bit little-endian mono PCM at 16 kHz, or return nothing when idle. The final short frame is padded automatically. Never wait for I/O in this callback.

Keep conversion and playback policy in the source. When decoding a file, let stream backpressure pace the producer. With live input, bound the queue and discard stale data. The mixer sums available frames, applies peak protection and publishes one stream per rover.

The returned function detaches the source. Define `close()` to stop any producers and release resources when detached or when the rover goes away. See [chargeComplete.js](chargeComplete.js) for a file-backed cue that can play alongside speech and forwarding.
