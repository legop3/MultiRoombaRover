# Flite provider

The Fedora installer builds `stream.c` against libflite. The helper writes
WAV samples to stdout from Flite's synthesis callback. The voice catalog and
provider options are defined in `index.js`.
