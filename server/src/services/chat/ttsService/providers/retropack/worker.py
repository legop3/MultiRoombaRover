import base64
import io
import json
import os
from pathlib import Path
import re
import sys
import textwrap
import wave

# Emulated engines and native hosts may print to stdout. Keep the JSON line
# protocol on a private descriptor and send everything else to stderr.
protocol = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)

from retro_tts.cli import _render  # noqa: E402  (after the stdout redirect)

# Engines exposed by this provider. WinTalker needs Wine.
ENGINES = ("sam", "sapi4", "truevoice", "stspeech", "smoothtalker", "monologue", "prose2000", "doubletalkpc", "bestspeech",
           "softvoice", "echotalk", "mssam", "onecore", "lhtts", "outspoken",
           "tigerspeech", "leopardspeech", "lionspeech")
GAP_SECONDS = 0.12


def send(kind, **fields):
    protocol.write(json.dumps({"type": kind, **fields}) + "\n")
    protocol.flush()


def phrases(text):
    # Every engine renders a complete WAV. Rendering sentence by sentence lets
    # the first sentence play while later ones are synthesized.
    for sentence in re.split(r"(?<=[.!?])\s+", text.strip()):
        yield from textwrap.wrap(sentence, 200)


def render_pcm(engine, text, voice, rate, pitch):
    wav = _render(engine, text, rate, pitch, voice)
    with wave.open(io.BytesIO(wav)) as source:
        if source.getnchannels() != 1 or source.getsampwidth() not in (1, 2):
            raise RuntimeError(f"{engine} returned unsupported audio")
        return source.getframerate(), source.getsampwidth(), source.readframes(source.getnframes())


def synthesize(request):
    engine = request["engine"]
    if engine not in ENGINES:
        raise RuntimeError(f"Unknown engine: {engine}")
    started = False
    for part in phrases(request["text"]):
        sample_rate, width, pcm = render_pcm(
            engine, part, request.get("voice"), request["rate"], request["pitch"])
        if not started:
            send("format", channels=1, bits=width * 8, sampleRate=sample_rate)
            started = True
        else:
            # Each WAV is trimmed at its edges; restore a short sentence pause.
            silence = b"\x80" if width == 1 else b"\x00\x00"
            pcm = silence * int(sample_rate * GAP_SECONDS) + pcm
        for offset in range(0, len(pcm), 8192):
            send("audio", data=base64.b64encode(pcm[offset:offset + 8192]).decode("ascii"))
    if not started:
        raise RuntimeError("Nothing to speak")
    send("done")


def audible(engine, voice, rate=50, pitch=50):
    try:
        _, width, pcm = render_pcm(engine, "Testing the speech synthesizer.", voice, rate, pitch)
    except Exception as error:  # noqa: BLE001
        print(f"{engine} {voice}: {error}", file=sys.stderr)
        return None
    if width == 1:
        return pcm if pcm and max(pcm) - min(pcm) > 8 else None
    samples = memoryview(pcm).cast("h")
    return pcm if samples and max(samples) - min(samples) > 512 else None


def catalog(module_dir):
    # The pack's Speech Dispatcher configs name each engine's voices.
    result = {}
    for config in sorted(Path(module_dir).glob("*.conf")):
        content = config.read_text()
        match = re.search(r"--engine (\w+)", content)
        if not match or match.group(1) not in ENGINES:
            continue
        engine = match.group(1)
        names = re.findall(r'^AddVoice "[^"]*" "[^"]*" "([^"]+)"', content, re.M)
        voices = [name for name in names if audible(engine, name)]
        entry = {"voices": voices, "rate": False, "pitch": False}
        if voices:
            # A control is advertised only when moving it changes the audio.
            reference = audible(engine, voices[0])
            entry["rate"] = audible(engine, voices[0], rate=90) not in (None, reference)
            entry["pitch"] = audible(engine, voices[0], pitch=90) not in (None, reference)
        result[engine] = entry
    return result


if sys.argv[1:2] == ["--catalog"]:
    send_catalog = json.dumps(catalog(sys.argv[2]), indent=2)
    protocol.write(send_catalog + "\n")
    sys.exit(0)

for line in sys.stdin:
    try:
        synthesize(json.loads(line))
    except Exception as error:  # noqa: BLE001
        send("error", error=str(error))
