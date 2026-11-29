import base64
import json
from pathlib import Path
import sys
import textwrap

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / "engine"))
import macintalk3


def send(kind, **fields):
    print(json.dumps({"type": kind, **fields}), flush=True)


def render(text, emit):
    # The classic engine has a fixed text buffer and an utterance buffer limit.
    parts = [text] if len(text) <= 300 else textwrap.wrap(text, width=300)
    for part in parts:
        engine.speak(engine.translate(part), sink=emit)


def configure(voice, rate, pitch, inflection, numbers):
    if not engine.select(voices[voice]):
        raise RuntimeError(f"MacinTalk 3 could not select {voice}")
    engine.set_rate(rate)
    engine.set_pitch(round(pitch * 10))
    engine.set_inflection(inflection)
    engine.number_mode = numbers


folder, installed = macintalk3.find([str(ROOT / "assets")])
voices = {voice.name: voice for voice in installed}
engine = macintalk3.Engine(folder, installed, voices["Ralph"])

if sys.argv[1:] == ["--voices"]:
    for name in voices:
        try:
            configure(name, 175, 0, 50, "words")
            samples = bytearray()
            render("Testing the speech synthesizer.", samples.extend)
            if samples and max(samples) > min(samples):
                print(name)
        except Exception as error:
            print(f"{name}: {error}", file=sys.stderr)
    sys.exit(0)

for line in sys.stdin:
    try:
        request = json.loads(line)
        configure(request["voice"], request["rate"], request["pitch"],
                  request["inflection"], request["numbers"])
        send("format", channels=1, bits=8, sampleRate=macintalk3.NATIVE_RATE)

        def emit(pcm):
            for offset in range(0, len(pcm), 4096):
                data = base64.b64encode(pcm[offset:offset + 4096]).decode("ascii")
                send("audio", data=data)

        render(request["text"], emit)
        send("done")
    except Exception as error:
        send("error", error=str(error))
