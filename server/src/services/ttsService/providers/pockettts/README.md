# Pocket TTS

The installer verifies the upstream Linux binary and populates the model and
voice cache at build time. A warm upstream worker serves audio on an ephemeral
loopback port inside the container. The provider forwards the response body as
a WAV stream and accepts only the built-in voice names in its catalog.
