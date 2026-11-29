# OutSpoken (MacInTalk 3)

The Fedora installer pins the [Linux OutSpoken host and adapter](https://github.com/devinprater/retro-tts-pack)
and verifies the SHA-256 of the original Apple resource archive identified by
upstream. Apple resources are fetched at build time. The installer probes
each compatible voice and writes the names that produced speech to the catalog.
Ralph is the default.

Each rover and PTZ gets its own prewarmed workers. The emulator sends unsigned
8-bit samples from its Sound Manager callback at 22,254 Hz, and the shared
worker converts them to PCM16. The adapter pumps one callback at a time to
deliver the first speech buffer before subsequent buffers are synthesized.

The AUTO-inspired preset mixes Ralph two semitones below his usual pitch with
a quieter Zarvox layer. The engines render concurrently. The mixer combines
their available PCM without rendering a complete utterance first. This is a
fan-inspired preset using the original Mac voices.

The browser exposes the verified voices, speaking rate, pitch offset,
inflection, and number pronunciation. Fixed calibration gain is applied
after resampling to the server's 16 kHz PCM format.
