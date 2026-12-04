"""Oracle check: torchaudio.functional.forced_align on the emissions dumped by align.ts.

Usage: uv run ref_align.py <song> [vocals|mix]
Compares path score and per-frame labels with ../results/<song>/ctc.<source>.json.
"""
import json
import sys
from pathlib import Path

import numpy as np
import torch
import torchaudio.functional as F

ROOT = Path(__file__).resolve().parent.parent


def main() -> None:
    song = sys.argv[1]
    source = sys.argv[2] if len(sys.argv) > 2 else "vocals"
    out_dir = ROOT / "results" / song
    ctc = json.loads((out_dir / f"ctc.{source}.json").read_text())
    T, V = ctc["frames"], ctc["vocabSize"]
    emissions = torch.from_numpy(np.fromfile(out_dir / f"emissions.{source}.f32", dtype=np.float32).reshape(T, V))
    targets = torch.tensor(ctc["tokens"], dtype=torch.int32)

    labels, scores = F.forced_align(emissions[None], targets[None], blank=ctc["blank"])
    labels = labels[0].numpy()
    ours = np.array(ctc["labels"])
    result = {
        "song": song,
        "source": source,
        "torchScore": round(float(scores[0].sum()), 3),
        "ourScore": round(ctc["score"], 3),
        "framesDiffering": int((labels != ours).sum()),
        "frames": T,
    }
    print(json.dumps(result))


if __name__ == "__main__":
    main()
