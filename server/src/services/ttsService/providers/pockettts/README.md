# Pocket TTS

The installer verifies the upstream Linux binary and populates the model and
voice cache at build time. Each playback destination gets a warm upstream worker on an ephemeral
loopback port because the native server serializes requests within one process. The provider forwards the response body as
a WAV stream and accepts only the built-in voice names in its catalog.
