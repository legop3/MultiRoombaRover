# Flite provider

The Fedora installer builds `stream.c` against libflite. The helper writes
WAV samples to stdout from Flite's synthesis callback. Besides the five voices
compiled into Fedora's Flite, it loads the additional CMU US English and Indic
`.flitevox` voice files pinned in `voices.sha256`. The voice catalog and
provider options are defined in `index.js`.
