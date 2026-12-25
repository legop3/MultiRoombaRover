import base64
from collections import OrderedDict
import json
from pathlib import Path
import sys
import textwrap

import onnxruntime
from piper import PiperConfig, PiperVoice, SynthesisConfig


ROOT = Path(__file__).resolve().parent
VOICES = json.loads((ROOT / "voices.json").read_text())


def send(kind, **fields):
    print(json.dumps({"type": kind, **fields}), flush=True)


def synthesize(voice, request):
    # Multi-speaker models name their speakers; unknown names use the default.
    speaker = voice.config.speaker_id_map.get(request.get("speaker") or "")
    config = SynthesisConfig(
        speaker_id=speaker,
        length_scale=request.get("duration"),
        noise_scale=request.get("noise"),
        noise_w_scale=request.get("timingNoise"),
    )
    send("format", channels=1, bits=16, sampleRate=voice.config.sample_rate)
    text = request["text"]
    # A long sentence otherwise becomes one unbounded ONNX inference call.
    parts = [text] if len(text) <= 240 else textwrap.wrap(text, width=240)
    for part in parts:
        for chunk in voice.synthesize(part, syn_config=config):
            audio = chunk.audio_int16_bytes
            for offset in range(0, len(audio), 8192):
                send("audio", data=base64.b64encode(audio[offset:offset + 8192]).decode("ascii"))
    send("done")


def load_voice(path):
    model = ROOT / "voices" / (path.replace("/", "-") + ".onnx")
    config = PiperConfig.from_dict(json.loads(Path(f"{model}.json").read_text()))
    options = onnxruntime.SessionOptions()
    # Several resident voices share one CPU. Limit each session's thread pool.
    options.intra_op_num_threads = 2
    options.add_session_config_entry("session.intra_op.allow_spinning", "0")
    return PiperVoice(
        config=config,
        session=onnxruntime.InferenceSession(
            str(model), sess_options=options, providers=["CPUExecutionProvider"]
        ),
    )


# Each resident model holds roughly 100 MB. Load the default voice up front
# and the others on first use, keeping only the most recently used ones.
CACHED_VOICES = 2
voices = OrderedDict()


def voice(label):
    if label not in voices:
        voices[label] = load_voice(VOICES[label])
        while len(voices) > CACHED_VOICES:
            voices.popitem(last=False)
    voices.move_to_end(label)
    return voices[label]


voice(next(iter(VOICES)))
for line in sys.stdin:
    try:
        request = json.loads(line)
        synthesize(voice(request["voice"]), request)
    except Exception as error:
        send("error", error=str(error))
