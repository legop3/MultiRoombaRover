# OpenTV (TruVoice)

The Fedora image builds the pinned OpenTV C engine natively with its bundled
voice tables. The installer generates the voice list from the compiled engine.
The helper streams mono PCM in a WAV envelope from OpenTV's synthesis callback
into the shared rover and PTZ speech decoder.
