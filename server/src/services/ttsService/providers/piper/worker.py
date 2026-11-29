import base64
import json
from pathlib import Path
import sys

import onnxruntime
from piper import PiperConfig, PiperVoice, SynthesisConfig


ROOT = Path(__file__).resolve().parent
VOICES = json.loads((ROOT / "voices.json").read_text())


def send(kind, **fields):
    print(json.dumps({"type": kind, **fields}), flush=True)


def synthesize(voice, request):
    config = SynthesisConfig(
        length_scale=request.get("duration"),
        noise_scale=request.get("noise"),
        noise_w_scale=request.get("timingNoise"),
    )
    send("format", channels=1, bits=16, sampleRate=voice.config.sample_rate)
    for chunk in voice.synthesize(request["text"], syn_config=config):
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


voices = {label: load_voice(path) for label, path in VOICES.items()}
for line in sys.stdin:
    try:
        request = json.loads(line)
        synthesize(voices[request["voice"]], request)
    except Exception as error:
        send("error", error=str(error))
