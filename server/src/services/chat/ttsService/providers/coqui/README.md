# Coqui VITS

Single-speaker Coqui VITS models for Latin-script languages, run with the
pinned `sherpa-onnx` Python package. The models are character based, so each
reads any text, including English, with its own language's spelling rules.
Archives come from sherpa-onnx's `tts-models` release and are checked against
`models.sha256`.

Each destination's worker loads a model on first use (about five seconds) and
keeps the two most recently used. Synthesis runs about three times faster than real time on a desktop
CPU, sentence by sentence.
