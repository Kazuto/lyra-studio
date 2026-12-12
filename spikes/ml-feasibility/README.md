# M0 ML feasibility spike

Question: can Lyra Studio run stem separation (Demucs) and lyric alignment (wav2vec2 CTC) locally in onnxruntime-node, inside Electron, fast enough and accurately enough?

**Answer: yes. Keep onnxruntime-node as the ML runtime.** Alignment is a strong first draft, but not reliable enough to skip human review (see Q1).

Measured 2026-12-04 on the dev machine: AMD Ryzen 7 5800X (8 cores, 16 threads), 31 GB RAM, AMD Radeon RX 5700-class GPU (Navi 10, Vulkan via Mesa), Arch Linux, Node 24.14, Electron 45.6.1, onnxruntime-node 1.31.1.

## Running it

```sh
pnpm install
bash scripts/fetch-assets.sh                     # ~530 MB, verified against assets.lock
node src/separate.ts --song cortez-feel --ep cpu  # or --ep webgpu; writes results/<song>/
node src/align.ts --song cortez-feel --source vocals [--model wav2vec2-large-960h-lv60-self] [--ep webgpu]
node src/evaluate.ts --song cortez-feel --source vocals [--model ...]
node --test src/ctc.test.ts
pnpm electron-check                               # same models inside an Electron utilityProcess
node src/compare.ts <ref.wav> <est.wav>           # SDR / correlation between two stems

# Python reference (bootstraps uv into python/.bootstrap; nothing system-wide)
cd python && python3 -m venv .bootstrap && .bootstrap/bin/pip install uv && .bootstrap/bin/uv sync
.bootstrap/bin/uv run ref_separate.py cortez-feel                       # PyTorch htdemucs
.bootstrap/bin/uv run ref_align.py cortez-feel vocals                   # torchaudio forced_align oracle
.bootstrap/bin/uv run export_w2v2.py facebook/wav2vec2-large-960h-lv60-self [revision]
# The app's models (thkzt/lyra-studio-models) are these exports, quantized:
.bootstrap/bin/uv run --no-project --with onnxruntime==1.23.2 --with onnx python quantize_w2v2.py <model.onnx> <out.onnx>
```

Songs come from [JamendoLyrics](https://huggingface.co/datasets/jamendolyrics/jamendolyrics), which has hand-annotated word onsets:

| Song | Language | License | Length |
|---|---|---|---|
| [Cortez – Feel (Stripped)](https://www.jamendo.com/track/1481500/feel-stripped) | English | CC BY | 4:01 |
| [Rxbyn – Bad Side](https://www.jamendo.com/track/1556580/bad-side) | English | CC BY | 3:37 |
| [Durch Dick und Dünn – Freifliegen](https://www.jamendo.com/track/34276/freifliegen)¹ | German | CC BY-SA | 4:10 |

The audio isn't in this repository: `scripts/fetch-assets.sh` downloads it. The JSON files in `results/` are derived from these songs and their annotations, so the songs' licenses apply to them.

¹ Artist and title as the dataset lists them; its file is named `Freifliegen_-_durch.dick.und.duenn.mp3`, hence `results/freifliegen-dick-duenn/`.

## Results

### Separation (htdemucs, `demucs-web` ONNX export)

| Runtime | Song | Time | Real-time factor | Peak RSS |
|---|---|---|---|---|
| ORT CPU, 16 threads | Cortez | 94.9 s | 0.39 | 3.5 GB |
| ORT CPU, 16 threads | Rxbyn | 84.8 s | 0.39 | 3.5 GB |
| ORT CPU, 16 threads | Freifliegen | 96.1 s | 0.38 | 3.5 GB |
| ORT WebGPU (Vulkan) | Cortez | 40.3 s | 0.17 | 1.5 GB |
| PyTorch 2.4 CPU (reference) | Cortez | 114.8 s | 0.48 | – |

- **The CPU memory arena must be off** (`enableCpuMemArena: false`). With it on, peak RSS is 5.6 GB, with no speed benefit.
- **Parity:** the ONNX vocals match PyTorch htdemucs at 85 dB SDR, correlation 1.000. CPU and WebGPU outputs match each other at 86 dB. `demucs-web` leaves out Demucs's track-level normalization; `separate.ts` adds it.

### Alignment (word onsets vs JamendoLyrics annotations)

| Song | Input | Model | Median | p90 | ≤ 300 ms | Worst line start |
|---|---|---|---|---|---|---|
| Cortez | raw mix | base | 54 ms | 165 ms | 97.7 % | 17.1 s |
| Cortez | vocals | base | 50 ms | 163 ms | 98.3 % | 0.67 s |
| Cortez | vocals | large | 60 ms | 144 ms | **100 %** | 0.22 s |
| Rxbyn | raw mix | base | 59 ms | 426 ms | 85.5 % | 2.9 s |
| Rxbyn | vocals | base | 42 ms | 144 ms | 95.0 % | 2.8 s |
| Rxbyn | vocals | large | 49 ms | 130 ms | 96.8 % | **2.2 s** |
| Freifliegen | raw mix | base | 78 ms | 21.1 s | 63.0 % | 34.0 s |
| Freifliegen | vocals | base | 32 ms | 153 ms | 96.3 % | 0.20 s |
| Freifliegen | vocals | large | 28 ms | 84 ms | **100 %** | 0.09 s |

Models: base is `facebook/wav2vec2-base-960h`; large is `facebook/wav2vec2-large-960h-lv60-self`. Both are English-only CTC models and both are Apache-2.0.

Runtime for a ~4 min song:

| Model | Provider | Inference | Peak RSS |
|---|---|---|---|
| base | CPU | 8–10 s | 1.1 GB |
| large | CPU | 28–32 s | 3.1 GB |
| large | WebGPU | 7.7 s | 1.8 GB |

The Viterbi pass takes about 0.15 s in every configuration.

- **The CTC aligner** (`src/ctc.ts`) matches brute force on 200 random cases. On a real song it produces exactly the same path and score as torchaudio's `forced_align` (0 of 12,027 frames differ).
- **Separation first.** Aligning to the separated vocals instead of the raw mix is what keeps line starts within a second.
- **German works with the English model.** It does well at the word level on the German song.
- **Rxbyn's remaining errors are interjections.** "oh" and "hey" at line starts land 2.2–2.7 s off, and one "meant to be" phrase about 1.3 s off. These are almost certainly ad-libs that the lyrics don't spell out.
  - A wildcard "star" state between lines (`--star`) barely helps (97.5 % within 300 ms; line max unchanged).
  - Per-word CTC confidence only partly predicts these errors: 6 of the 14 words more than 300 ms off fall in the lowest-confidence 10 %.

### Electron

Inside an Electron 45 `utilityProcess` (`electron-check/`), both models load and run on both providers:

| Provider | Demucs segment | 30 s wav2vec2 window |
|---|---|---|
| CPU | 2.75 s | 1.68 s |
| WebGPU | 0.59 s | 0.37 s |

## Exit criteria

| # | Criterion | Result |
|---|---|---|
| R1 | Separation runs on CPU in Node and in a utilityProcess | ✅ Both, and on WebGPU too |
| R2 | ONNX vs PyTorch: vocal SDR within 0.2 dB, or correlation ≥ 0.999 | ✅ Correlation 1.000 (85 dB SDR between the two) |
| R3 | CPU real-time factor ≤ 1.0 at 16 threads | ✅ 0.38–0.39 (WebGPU 0.17) |
| R4 | Peak RSS ≤ 4 GB separation, ≤ 3 GB alignment | ✅ Separation 3.5 GB; base alignment 1.1 GB. ⚠️ Large alignment on CPU is 3.1 GB, just over; shorter windows (15 s) should fix it. |
| Q1 | Word median ≤ 150 ms, ≥ 80 % within 300 ms | ✅ All three songs (28–60 ms median, 96.8–100 % within 300 ms) |
| Q1 | No line start off by more than 1 s | ⚠️ 2 of 3 songs. Rxbyn fails on interjections, even after both fallbacks (large model, star token). |
| Q1 | Syllable onset mean ≤ 150 ms | ⏳ Not measured: needs about 60 hand-timed syllables (see below) |
| L1 | Every model's license recorded | ✅ See below. htdemucs weights are unresolved. |

**Go:** onnxruntime-node stays the ML runtime. Following the plan's fallback ladder for Q1, alignment ships as a **draft**: tap-timing and waveform dragging carry the final precision.

### Consequences for M2

- **Align to a vocal stem, not the raw mix.** After the spike, built-in separation was dropped: users bring their own stems (e.g. from Ultimate Vocal Remover). Alignment on the mix stays a fallback with a warning.
- **Session options:** `enableCpuMemArena: false`. Prefer WebGPU when the adapter exists, with CPU as the fallback. WebGPU is 2.3× faster for separation and about 4× for alignment here. It still needs checking on Windows and macOS.
- **Default to the large alignment model** when a GPU is available, or with 16 GB+ RAM; use the base model otherwise. Two follow-ups:
  - Try an int8-quantized large export to cut the 1.26 GB download.
  - Process 15 s windows on CPU to get under 3 GB.
- **Show per-word confidence in the timeline, but don't rely on it.** Make "re-tap this line" a one-key action, since interjections and ad-libs are where alignment fails.
- **Evaluate a German CTC model** (`jonatasgrosman/wav2vec2-large-xlsr-53-german`, Apache-2.0) against the English model, which already does well on German.

## Licenses (L1)

| Asset | License | Evidence |
|---|---|---|
| `onnxruntime-node` 1.31.1 | MIT | npm metadata |
| `demucs-web` 1.0.2 (code) | MIT | npm metadata, LICENSE |
| htdemucs weights (`timcsy/demucs-web-onnx`, exported from Meta's htdemucs) | **Unresolved** | HF card has no license. Demucs code is MIT and `adefossez/HTDemucs` is tagged MIT, but an HF discussion asking about commercial use has no maintainer answer, and the weights were once described as "provided for research purpose". **Decision needed.** |
| `facebook/wav2vec2-base-960h` (+ `onnx-community` ONNX conversion) | Apache-2.0 | HF card; the conversion lists it as `base_model` |
| `facebook/wav2vec2-large-960h-lv60-self` (exported here) | Apache-2.0 | HF card |
| `hyphen` 1.14.1 (code) | ISC | LICENSE |
| Hyphenation patterns en-us, de-1996 | To verify | The package strips the upstream hyph-utf8 headers; check them before shipping |
| JamendoLyrics annotations | MIT | Dataset LICENSE (excludes `lyrics/` and `mp3/`) |
| JamendoLyrics songs and lyrics used here | CC BY / CC BY-SA | `JamendoLyrics.csv` `LicenseType` |

## Follow-up

- **htdemucs weight license:** resolved by not shipping separation. Users import their own stems.
- **Syllable-level accuracy** is measured in M2 against the maintainer's hand-timed projects with their own vocal stems (`packages/ml/eval`), instead of hand-labelling syllables here.
