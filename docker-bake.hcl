# MultiRover image build
# Purpose: Lets the TTS engines live in their own Dockerfile.
# The main Dockerfile builds the runtime base, the TTS Dockerfile installs the
# engines on it, and the main Dockerfile adds the application on top.
# Build locally with `docker buildx bake --load`.

group "default" {
  targets = ["server"]
}

target "runtime-base" {
  target    = "runtime-base"
  platforms = ["linux/amd64"]
}

target "tts" {
  context   = "server/src/services/chat/ttsService/providers"
  contexts  = { runtime-base = "target:runtime-base" }
  platforms = ["linux/amd64"]
}

target "server" {
  target    = "runtime"
  contexts  = { tts = "target:tts" }
  platforms = ["linux/amd64"]
}
