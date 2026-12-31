# SVOX Pico

The installer builds the pinned [nanotts](https://github.com/gmn/nanotts)
front end with its bundled SVOX Pico engine and language files (US and UK
English, German, Spanish, French, and Italian). nanotts writes raw PCM to
stdout; the `stream` wrapper adds a WAV header. Text is passed on stdin.

nanotts's speed control lengthens speech as the value increases, so the
catalog calls it a duration multiplier.
