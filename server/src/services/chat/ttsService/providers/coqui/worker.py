from array import array
import base64
from collections import OrderedDict
import json
import os
from pathlib import Path
import re
import sys
import textwrap

# The ONNX runtime and sherpa-onnx log tokenizer warnings to stdout. Keep the
# JSON line protocol on a private descriptor and send everything else to stderr.
protocol = os.fdopen(os.dup(1), "w")
os.dup2(2, 1)

import sherpa_onnx  # noqa: E402

ROOT = Path(__file__).resolve().parent
VOICES = json.loads((ROOT / "voices.json").read_text())
# Models take seconds to load and about 110 MB each. A worker loads a voice on
# first use and keeps only the most recently used ones.
CACHED_MODELS = 2
loaded = OrderedDict()


def send(kind, **fields):
    protocol.write(json.dumps({"type": kind, **fields}) + "\n")
    protocol.flush()


def model(voice):
    if voice not in loaded:
        directory = ROOT / "models" / VOICES[voice]
        config = sherpa_onnx.OfflineTtsModelConfig(
            vits=sherpa_onnx.OfflineTtsVitsModelConfig(
                model=str(directory / "model.onnx"), tokens=str(directory / "tokens.txt")),
            # Several destinations share one CPU. Limit each session's thread pool.
            num_threads=2, provider="cpu")
        loaded[voice] = sherpa_onnx.OfflineTts(sherpa_onnx.OfflineTtsConfig(model=config))
        while len(loaded) > CACHED_MODELS:
            loaded.popitem(last=False)
    loaded.move_to_end(voice)
    return loaded[voice]


def synthesize(request):
    tts = model(request["voice"])
    send("format", channels=1, bits=16, sampleRate=tts.sample_rate)
    # Generate sentence by sentence so playback starts before the whole
    # message is synthesized.
    for sentence in re.split(r"(?<=[.!?])\s+", request["text"].strip()):
        for part in textwrap.wrap(sentence, 200):
            audio = tts.generate(part, sid=0, speed=request["speed"])
            # Float samples to PCM16 (the server image is little-endian).
            pcm = array("h", (round(max(-1.0, min(1.0, sample)) * 32767) for sample in audio.samples)).tobytes()
            for offset in range(0, len(pcm), 8192):
                send("audio", data=base64.b64encode(pcm[offset:offset + 8192]).decode("ascii"))
    send("done")


for line in sys.stdin:
    try:
        synthesize(json.loads(line))
    except Exception as error:  # noqa: BLE001
        send("error", error=str(error))
