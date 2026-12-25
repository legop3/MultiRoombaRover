# rsynth

The installer builds the pinned [rsynth](https://github.com/rhdunn/rsynth)
Klatt formant synthesizer without a pronunciation dictionary, so it speaks with
letter-to-sound rules. It patches an uninitialised pitch-contour value that
made monotone output vary between runs. The `stream` wrapper adds a WAV header
to rsynth's raw PCM. Text is passed on stdin.
