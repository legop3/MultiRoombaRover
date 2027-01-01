# Gnuspeech

The installer builds the pinned [GnuspeechSA](https://github.com/mym-br/gnuspeech_sa)
articulatory synthesizer with its English data. Voice, tempo, and pitch offset
are fields of the engine's control-model file, so the `stream` wrapper creates
a private config directory per request and removes it on exit. The engine
writes a complete WAV, which the wrapper sends to stdout.
