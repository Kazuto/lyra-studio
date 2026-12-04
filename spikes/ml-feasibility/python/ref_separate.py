"""Reference separation with upstream PyTorch htdemucs, for parity against the ONNX path.

Usage: uv run ref_separate.py <song>
Writes ../results/<song>/{vocals,instrumental}.torch.wav. Uses the same ffmpeg decode as the
Node scripts and no random shifts, so differences come from the model runtime and overlap-add only.
"""
import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf
import torch
from demucs.apply import apply_model
from demucs.pretrained import get_model

ROOT = Path(__file__).resolve().parent.parent


def decode(path: Path) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", "44100", "pipe:1"],
        check=True, capture_output=True,
    ).stdout
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).T.copy()


def main() -> None:
    song = sys.argv[1]
    out_dir = ROOT / "results" / song
    torch.set_num_threads(16)
    model = get_model("htdemucs")
    model.eval()

    wav = torch.from_numpy(decode(ROOT / "assets" / "songs" / song / "audio.mp3"))
    ref = wav.mean(0)
    mean, std = ref.mean(), ref.std()
    start = time.perf_counter()
    with torch.no_grad():
        sources = apply_model(model, ((wav - mean) / std)[None], shifts=0, split=True, overlap=0.25, progress=False)[0]
    elapsed = time.perf_counter() - start
    sources = sources * std + mean

    names = model.sources  # ['drums', 'bass', 'other', 'vocals']
    vocals = sources[names.index("vocals")]
    instrumental = sum(sources[names.index(n)] for n in ("drums", "bass", "other"))
    sf.write(out_dir / "vocals.torch.wav", vocals.T.numpy(), 44100, subtype="FLOAT")
    sf.write(out_dir / "instrumental.torch.wav", instrumental.T.numpy(), 44100, subtype="FLOAT")
    result = {"song": song, "runtime": "pytorch-cpu", "separateMs": round(elapsed * 1000),
              "realTimeFactor": round(elapsed / (wav.shape[1] / 44100), 3)}
    (out_dir / "separate.torch.json").write_text(json.dumps(result, indent=2))
    print(json.dumps(result))


if __name__ == "__main__":
    main()
