"""Exports a Hugging Face wav2vec2 CTC model to ONNX for align.ts.

Usage: uv run export_w2v2.py facebook/wav2vec2-large-960h-lv60-self [revision]
Writes ../assets/models/<name>/{model.onnx,vocab.json,preprocessor_config.json,config.json}.
The app's models are then quantized with quantize_w2v2.py.
"""
import shutil
import sys
from pathlib import Path

import torch
from huggingface_hub import snapshot_download
from transformers import Wav2Vec2ForCTC

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    repo = sys.argv[1]
    revision = sys.argv[2] if len(sys.argv) > 2 else None
    out_dir = ROOT / "assets" / "models" / repo.split("/")[-1]
    out_dir.mkdir(parents=True, exist_ok=True)
    local = Path(snapshot_download(repo, revision=revision, allow_patterns=["*.json", "*.bin", "*.safetensors"]))
    for name in ("vocab.json", "preprocessor_config.json", "config.json"):
        shutil.copy(local / name, out_dir / name)

    model = Wav2Vec2ForCTC.from_pretrained(local)
    model.eval()
    dummy = torch.randn(1, 16000 * 4)
    torch.onnx.export(
        model, (dummy,), out_dir / "model.onnx",
        input_names=["input_values"], output_names=["logits"],
        dynamic_axes={"input_values": {0: "batch", 1: "samples"}, "logits": {0: "batch", 1: "frames"}},
        opset_version=17,
    )
    print(f"exported {repo} -> {out_dir}")


if __name__ == "__main__":
    main()
