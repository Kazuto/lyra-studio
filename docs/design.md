# Lyra Studio — Design

Status: draft v0.2 · 2026-12-04 · decisions from the initial planning interview, corrected after tooling research

## 1. Product scope

Lyra Studio is a cross-platform desktop editor (Windows, macOS, Linux) that goes from a song and its lyrics to a finished karaoke video:

```
audio + lyrics → stem separation → syllable splits → AI draft alignment → timing fixes → styling → MP4
```

It is inspired by Karafun Studio and KaddaOKTools. KaddaOKTools only times lyrics and hands rendering to Windows-only apps (YTMM, Karaoke Builder Studio). Lyra Studio owns its renderer, which is what makes it multi-platform.

License: GPL-3.0. Distributed through GitHub Releases.

### In scope for v1

- Classic paged wipe presentation: 2–4 lines per page, per-syllable color wipe, countdown dots, title card
- Syllable-level timing (start and end per syllable)
- Multi-singer data model; UI limited to a per-line singer picker
- Local stem separation (Demucs-class model) and an AI forced-alignment draft
- Tap-timing with slowed playback (25–100%, pitch preserved) and drag editing on the waveform
- Auto paging with manual overrides; both full-page swap and rolling line replacement
- JSON themes with built-in presets, per-singer colors, color/image/video backgrounds
- KBS `.kbp` import and export
- Western scripts (Latin, Cyrillic, Greek) with per-language auto-hyphenation

### Deferred (the model is ready, the feature is not in v1)

- CJK text and furigana/ruby (`Syllable.ruby` already exists)
- Full duet UI: per-syllable singers, simultaneous lines, backing-vocal styling
- Other layout modes (scrolling, word-pop) behind the `LayoutMode` interface
- `.ass`, enhanced LRC, UltraStar, MP3+G (CDG) export
- Per-line style overrides
- Code signing, notarization, auto-update
- Lyric transcription for songs without lyrics

### Non-goals

- A free-form motion-graphics compositor
- Web or mobile builds
- Any cloud service

## 2. Decisions

| Area | Decision | Why |
|---|---|---|
| Scope | Full pipeline including the video renderer | The existing renderers are Windows-only; owning the renderer is the cross-platform story |
| Platforms | Desktop: Windows, macOS, Linux | Separation, rendering and low-latency audio need native resources |
| App stack | Electron + TypeScript | Chromium on every OS gives one pixel-identical renderer for preview and export |
| UI | Vue 3 + Pinia, scaffolded with electron-vite | Strongest framework for the maintainer |
| State and undo | Framework-free core package; edits are commands run through Immer `produceWithPatches` | Export renderer and tests use the model without Vue; undo/redo for free |
| Presentation | Classic paged wipe as the only v1 layout mode, behind a pluggable interface | Core karaoke look first; other modes later without touching timing |
| Timing unit | Syllable with start + end; Page > Line > Word > Syllable | Correct wipe speed on held notes; rests are explicit |
| Singers | Singer ID on every line (optionally on syllables) from day one | Avoids a format migration when duets arrive |
| Timing methods | AI draft alignment, then tap re-timing and waveform dragging | Fast first pass, precise human correction |
| Separation | Built-in, local; users can supply their own stems instead | Good first-run experience, no cloud dependency |
| ML runtime | onnxruntime-node in an Electron `utilityProcess`; models downloaded on first use | ~50 MB runtime instead of a multi-GB Python bundle |
| Export | Lyrics overlay rendered offscreen at exact frame times; the export window's preload pipes frames straight into a bundled ffmpeg for compositing and encoding | Deterministic, faster than real time, same renderer as preview; going through main would cap export at about real time |
| Languages | Western scripts in v1; CJK-ready model | Keeps v1 layout simple without painting the format into a corner |
| Audio | Web Audio; our own AudioWorklet holds the PCM and drives Rubber Band (`rubberband-wasm`, C API); latency compensation and calibration | Slowed, pitch-preserved playback for accurate tapping, with an exact song-position clock |
| Project format | Project folder with versioned `project.json` | Human-readable, diffable, robust to crashes; zip it for sharing |
| Interchange | KBS `.kbp` import + export only | The format today's KBS/KaddaOKTools users live in |
| Paging | Auto paging with overrides that survive re-alignment | Works out of the box, fixable when the algorithm is wrong |
| Styling | JSON themes + per-singer colors; no per-line styles in v1 | Reusable and shareable without style-inheritance complexity |
| UX flow | New-project wizard, then one main workspace | Guided setup; no tab-hopping while fixing timing |
| Release | GitHub Actions + electron-builder, unsigned in v1 | No cost or secrets before there is an audience |
| Testing | Layered: core unit tests, golden frames, alignment benchmark, one e2e path | Timing math, the `.kbp` parser and wipe rendering are where silent bugs hide |

## 3. Architecture

### Processes

```
┌──────────────────────── Electron main ────────────────────────┐
│ windows · project folder I/O · job queue · model downloads    │
│ ffmpeg decode/peaks · export orchestration (progress, cancel) │
└───────┬──────────────────┬──────────────────┬─────────────────┘
        │ IPC              │ MessagePort      │ IPC (control only)
┌───────▼────────┐ ┌───────▼────────┐ ┌───────▼─────────────────┐
│ Editor window  │ │ ml-worker      │ │ Export window (hidden)  │
│ Vue + Pinia    │ │ utilityProcess │ │ core + render → RGBA    │
│ core + render  │ │ onnxruntime    │ │ preload owns ffmpeg     │
└────────────────┘ └────────────────┘ └───────┬─────────────────┘
                                              │ stdin (rawvideo rgba)
                                      ┌───────▼────────┐
                                      │ ffmpeg (GPL,   │
                                      │ x264 + AAC)    │
                                      └────────────────┘
```

Frames go from the export window to ffmpeg without passing through main. Electron IPC copies buffers at about 225 MB/s, and one 1080p RGBA frame is 8.3 MB, so a detour through main would cap export at about real time. The export window loads only local app content; its preload runs with `sandbox: false` and `contextIsolation: true`.

### Repository layout (pnpm workspaces)

```
apps/desktop/      electron-vite app: main/, preload/, renderer/ (Vue 3 + Pinia)
packages/core/     model, commands + undo, paging, syllabification, timing ops (no Vue, no DOM)
packages/render/   layout and Canvas/WebGL drawing of the lyrics overlay (no Vue)
packages/ml/       ml-worker: separation, CTC alignment, model registry
packages/kbp/      .kbp parser and writer
fixtures/          short freely licensed songs, .kbp samples, golden frames
```

Dependency rule: `render` and `kbp` depend on `core`; `desktop` depends on everything; `ml` has no app-side dependencies. Only `apps/desktop` imports Vue.

Package scope is `@lyra/*`. Workspace packages export their TypeScript source (`"exports": {".": "./src/index.ts"}`) and appear in `apps/desktop`'s devDependencies, so electron-vite bundles them; they are never loaded as `.ts` at runtime.

### Data model (`packages/core`)

```ts
type Ms = number; // integer milliseconds from the start of the original audio

interface Project {
  schemaVersion: number;
  meta: { title: string; artist: string; language: string };
  audio: { original: MediaRef; instrumental?: MediaRef; vocals?: MediaRef };
  singers: Singer[];
  lines: Line[];
  paging: PagingSettings & { overrides: PageOverride[] };
  themeId: string;
  background: Background;
}

interface Singer { id: string; name: string; colors?: Partial<WipeColors> }
interface Line { id: string; singerId: string; words: Word[] }
interface Word { id: string; syllables: Syllable[] }
interface Syllable {
  id: string;
  text: string;
  start: Ms | null;    // null = not timed yet
  end: Ms | null;
  singerId?: string;   // overrides the line's singer
  ruby?: string;       // reserved for furigana
}

interface PagingSettings {
  mode: 'pageSwap' | 'rolling';
  linesPerPage: 2 | 3 | 4;
  breakOnGapMs: Ms;    // force a new page after an instrumental gap this long
  leadInMs: Ms;        // show a page this long before its first syllable
}

// Anchored to line IDs, not times, so overrides survive re-alignment.
type PageOverride =
  | { kind: 'breakBefore'; lineId: string }
  | { kind: 'noBreakBefore'; lineId: string }
  | { kind: 'showAt'; lineId: string; at: Ms }
  | { kind: 'clearAt'; lineId: string; at: Ms };
```

Rules:

- The document is immutable. Every edit is a `Command` run through `produceWithPatches`. Patches feed the undo stack, and consecutive patches from one drag gesture are merged into a single undo step.
- Pinia holds the current document in a `shallowRef` plus a version counter. Large or hot data (waveform peaks, playhead) stays outside Vue reactivity.
- `schemaVersion` and a migration chain exist from the first commit.

### Project folder

```
MySong.lyra/
  project.json
  media/        original audio and background image/video, copied in on import
  stems/        vocals.flac, instrumental.flac
  cache/        waveform peaks, alignment emissions (safe to delete)
```

On macOS the folder is registered as a document package so Finder shows it as a single file. "Export archive" zips the folder for sharing, without `cache/`.

### Rendering

- `packages/render` draws the lyrics overlay as a pure function of `(project, theme, t, width, height)`. Preview and export both call it, so they cannot drift apart.
- Preview: the overlay canvas sits above an `<img>` or `<video>` background and is driven by the audio clock.
- Export: a hidden window steps `t = n / fps`, draws on an `OffscreenCanvas`, reads back RGBA, and its preload writes the frames to ffmpeg's stdin (`-f rawvideo -pix_fmt rgba`) with backpressure. Frames that don't change (no wipe in progress) are repeated without redrawing. ffmpeg scales or loops the background, overlays the lyrics in RGB, converts once to BT.709 YUV (avoiding ffmpeg's default BT.601 color shift), muxes the instrumental and encodes H.264 (x264) + AAC into MP4.
- In production the renderer is served from a privileged `lyra-app://` scheme, because `fetch()` of WASM and AudioWorklet module loading don't work reliably from `file://`. Project media is served through `lyra-media://`, which is restricted to the open project folder.
- Fonts: bundled OFL fonts plus system fonts. Export waits for `document.fonts.ready` before the first frame.

### Audio

- ffmpeg decodes any input to PCM; waveform peaks are computed once and cached.
- Playback uses Web Audio. Our own AudioWorklet holds the decoded PCM and drives Rubber Band through its C API (`rubberband-wasm`) for 25–100% speed with pitch preserved. Because the worklet knows exactly which input frames it has consumed, it can report the song position precisely; a pass-through stretcher node could not.
- Tap time = `AudioContext.currentTime − outputLatency − calibrationOffset`, mapped back through the playback rate to song time. A one-time "tap to the beat" calibration is stored per machine.
- Default keys match KaddaOKTools: `→` starts the next syllable, `↓` ends the current one without starting the next.

### ML pipeline (`packages/ml`)

1. **Separation.** A Demucs-class model runs in onnxruntime-node. STFT/iSTFT run in TypeScript outside the ONNX graph, and audio is processed in overlapping chunks. Execution providers available in the onnxruntime-node prebuilt binaries: CUDA 12 (Linux x64 only, needs a user-installed CUDA/cuDNN), DirectML (Windows), CoreML (macOS), WebGPU (experimental; Windows, Linux x64, macOS), and CPU as the fallback.
2. **Alignment.** The vocal stem is resampled to 16 kHz, run through a wav2vec2 CTC model in chunks, and force-aligned against the normalized lyric characters with Viterbi. The resulting character spans map directly to syllable start and end times.
3. **Models** download on first use into the user data directory. Each is checksummed, and its license is shown before download.

Jobs report progress and can be cancelled. Separation writes into `stems/`. Alignment results arrive as one undoable "Apply alignment" command, so it can be re-run without losing manual page overrides.

### UX

- **New-project wizard:** choose audio (and optional instrumental or vocal stems), paste lyrics, review the suggested syllable splits, then start separation and alignment in the background. The wizard asks for every file; it never guesses from the folder contents (a known KaddaOKTools annoyance).
- **Workspace:** preview canvas, lyrics/syllable panel, waveform timeline with draggable syllable blocks, a tap-timing mode on the selected range, a style panel, and an export dialog.

## 4. Milestones

| | Goal | Exit criteria |
|---|---|---|
| M0 | ML spike (1–2 days, Linux) | Demucs-class separation and CTC syllable alignment run in onnxruntime-node on one song. Record CPU and GPU (WebGPU/Vulkan on the AMD dev machine) times and the onset error against hand timing. If this fails, revisit the ML runtime (Python or Rust sidecar) before M2; M1 has no ML code and is not blocked. |
| M1 | Vertical slice, no ML in the app | Monorepo, CI (lint, unit tests). Core model with undo. Project folder I/O. Load audio, paste lyrics, syllable splits, tap-timing at reduced speed, waveform dragging, auto-paged preview with the default theme, MP4 export on a solid background. First golden-frame tests. |
| M2 | AI pipeline | ml-worker, model download manager, separation, alignment, background jobs in the wizard with progress and cancel. Alignment benchmark in CI (CPU). |
| M3 | Paging and styling | Page overrides, page-swap and rolling modes, JSON themes and presets, per-singer colors, image/video backgrounds, title card, countdown dots, per-line singer picker. |
| M4 | KBS interop | `.kbp` import and export with round-trip fixture tests. Unknown or unsupported fields are preserved, not dropped. |
| M5 | Release | electron-builder on a GitHub Actions matrix: Windows NSIS + portable zip, macOS dmg (arm64 + x64), Linux AppImage + .deb (+ AUR). Unsigned-install instructions in the README. |

## 5. Testing

- **Unit (Vitest):** timing commands and undo, paging, syllabification, CTC Viterbi, `.kbp` round-trips against fixture files.
- **Golden frames:** render frames at fixed timestamps in headless Electron and pixel-diff against stored baselines (with a small tolerance for font anti-aliasing differences between operating systems).
- **Alignment benchmark:** a few short, freely licensed songs with hand-timed syllables; report mean and p95 onset error in ms, and fail on regressions.
- **End-to-end (Playwright for Electron):** one happy path from the wizard to an exported MP4.

## 6. Risks and open questions

- **Model licenses.** Meta's MMS alignment weights are CC-BY-NC-4.0, which conflicts with users making commercial karaoke videos, so they are excluded. Use Apache-2.0 wav2vec2 models (`facebook/wav2vec2-base-960h` for English, `jonatasgrosman/wav2vec2-large-xlsr-53-german` for German).
- **Demucs weight license.** The Demucs code is MIT and the HF page is tagged MIT, but a commercial-use question on HF has no maintainer answer, and the weights were once described as "provided for research purpose". Decide at the end of M0: ship as an optional download with a notice and prominent bring-your-own-stems, or find a clearly licensed separation model.
- **Demucs in ONNX.** Community ports exist (e.g. `demucs-web`, MIT, STFT outside the graph), but quality and speed across execution providers are unproven. M0 exists to find out.
- **Rubber Band wrapper license.** Upstream Rubber Band is GPL-2.0-or-later, but the `rubberband-wasm` wrapper says "GPLv2" without "or later". Clarify with its author, or rebuild the WASM from upstream with our own glue, before M5.
- **Export frame throughput.** Resolved by design (export window pipes straight to ffmpeg). M1 benchmarks it with a target of at least 2× real time at 1080p30.
- **CPU-only machines.** Separation may take several minutes per song. Show an honest estimate and allow skipping (bring your own stems).
- **Hyphenation is not sung syllabification.** TeX patterns avoid splits a singer would make (e.g. single-letter syllables). The wizard's split review step must make corrections fast.
- **KaddaOKTools code reuse.** Check its license before borrowing anything (especially `.kbp` handling).
- **Still open:** Vue component library (Reka UI, PrimeVue or Naive UI); minimum supported hardware; bundled font set.

## 7. Tooling notes

- **TypeScript is pinned to 6.0.x.** TypeScript 7 lacks the classic compiler API that vue-tsc and typescript-eslint need. Don't use `baseUrl` (deprecated in 6.0).
- **pnpm** uses the `allowBuilds` map in `pnpm-workspace.yaml` to approve install scripts.
- **`apps/desktop` has no runtime `dependencies` in M1.** Everything is bundled, which keeps electron-builder away from pnpm's node_modules layout until native modules (onnxruntime-node) arrive in M2.
- **ffmpeg** comes from pinned, checksummed static GPL builds placed in `extraResources`: BtbN for Windows and Linux, evermeet.cx and osxexperts.net for macOS. Not `ffmpeg-static`, which is stuck on ffmpeg 6.1.
- **onnxruntime-node** (M2): skip its install-time CUDA download unless needed, `asarUnpack` its `bin/` folder, and prune other platforms' binaries from the package.
