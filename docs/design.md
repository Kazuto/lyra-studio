# Lyra Studio — Design

Status: draft v0.8 · 2026-12-12 · decisions from the initial planning interview, corrected after tooling research and the M0 spike (no built-in stem separation), updated for M3 (paging, styles, backing vocals), M4 (YouTube Movie Maker files instead of `.kbp`), M5 (export options and the render queue), singer lanes (per-syllable singers) and the M6 plan (a public beta before more features)

## 1. Product scope

Lyra Studio is a cross-platform desktop editor (Windows, macOS, Linux) that goes from a song and its lyrics to a finished karaoke video:

```
audio (+ your own stems) + lyrics → syllable splits → AI draft alignment → timing fixes → styling → MP4
```

It is inspired by Karafun Studio and KaddaOKTools. KaddaOKTools only times lyrics and hands them to YouTube Movie Maker (YTMM), a Windows-only app, for rendering. Lyra Studio owns its renderer, which is what makes it multi-platform.

License: GPL-3.0. Distributed through GitHub Releases and the AUR, first as a public beta (v0.x) shared with a few people; their reports decide which features come next.

### In scope for v1

- Paged wipe presentation: 1–4 lines on screen, swapped as whole pages or rolling line by line; a wipe by syllable, word or line with an optional soft edge; countdown dots and a title card
- Syllable-level timing (start and end per syllable)
- Singers per line, named in the lyrics (`[Mira]`), with colors of their own and optionally their names above their lines; in duets, single syllables, words or lines go to another singer by dragging them to that singer's lane on the timeline
- Backing vocals: lines in parentheses (`(ooh ooh)`), timed apart from the lead lines and shown in a look of their own
- Your own stems (vocals and instrumental, e.g. from Ultimate Vocal Remover) and a local AI forced-alignment draft
- Tap-timing with slowed playback (25–100%, pitch preserved) and drag editing on the waveform; a playback volume with mute
- Auto paging with manual overrides; both full-page swap and rolling line replacement
- Styles from JSON presets (four built in, plus your own), bundled and installed fonts, and backgrounds with dimming: a color, a picture, a video, or a generated one that follows the singing
- MP4 export in H.264, H.265 or AV1 at 720p, 1080p, 1440p or 4K and 25, 30 or 60 fps, in three quality presets with a known size limit, through a render queue that runs in the background and outlives a restart
- YouTube Movie Maker files, as KaddaOKTools makes them: projects (`.rzmmpj`) come in with their song, stems, background and timed lyrics; timed lyrics (`.rzlrc`) come in and go back out
- Western scripts (Latin, Cyrillic, Greek) with per-language auto-hyphenation
- Windows x64, macOS on Apple Silicon (14 or later) and Linux x64, as unsigned installers
- A log file, "Report a problem…" (a prefilled GitHub issue the user reviews before sending) and a notice when a newer version is out

### Deferred (the model is ready, the feature is not in v1)

- CJK text and furigana/ruby (`Syllable.ruby` already exists)
- Lead lines sung at the same time (each singer's lane timed on its own); for now singers take turns in one lead order, and parts sung over the lead are backing vocals
- Other layout modes (scrolling, word-pop) as further paging modes of the placement engine
- `.ass`, enhanced LRC, UltraStar, MP3+G (CDG) export
- Karaoke Builder Studio `.kbp` import and export, if its users ask for it
- Per-line style overrides
- Code signing, notarization, auto-update (the beta only tells users that a new version is out)
- Intel Macs: onnxruntime-node ships no darwin-x64 binary
- Editor additions from the mockups, until beta users ask for them: per-line play buttons. Looping a line is left out: the fine-tune view loops the line round the syllable it tunes
- Lyric transcription for songs without lyrics

### Non-goals

- A free-form motion-graphics compositor
- Web or mobile builds
- Any cloud service (the update check reads GitHub's public releases API, sends nothing and can be turned off), and any telemetry

## 2. Decisions

| Area | Decision | Why |
|---|---|---|
| Scope | Full pipeline including the video renderer | The existing renderers are Windows-only; owning the renderer is the cross-platform story |
| Platforms | Desktop: Windows x64, macOS arm64 (14 or later), Linux x64 | Alignment, rendering and low-latency audio need native resources. onnxruntime-node ships macOS binaries only for Apple Silicon, built for macOS 14, which every Apple Silicon Mac can run |
| App stack | Electron + TypeScript | Chromium on every OS gives one pixel-identical renderer for preview and export |
| UI | Vue 3 + Pinia, scaffolded with electron-vite | Strongest framework for the maintainer |
| State and undo | Framework-free core package; edits are commands run through Immer `produceWithPatches` | Export renderer and tests use the model without Vue; undo/redo for free |
| Presentation | Paged wipe, as page swap or rolling lines, both from one placement engine (`placeLines`) | Core karaoke look first; other modes later without touching timing |
| Timing unit | Syllable with start + end; Page > Line > Word > Syllable | Correct wipe speed on held notes; rests are explicit |
| Singers | Singer ID on every line (optionally on syllables) from day one | Avoids a format migration when duets arrive |
| Backing vocals | A flag on the line; backing lines are timed as a track of their own and placed apart from the lead | They are sung over the lead lines, so one syllable order for the whole song can't hold them |
| Timing methods | AI draft alignment, then tap re-timing and waveform dragging | Fast first pass, precise human correction |
| Separation | None built in; users import their own vocal and instrumental stems | The best separation models are community-tuned (UVR) and change quickly, and the htdemucs weights' license is unclear (M0) |
| ML runtime | onnxruntime-node in an Electron `utilityProcess`; models downloaded on first use | ~50 MB runtime instead of a multi-GB Python bundle |
| Export | Lyrics overlay rendered offscreen at exact frame times; the export window's preload pipes frames straight into a bundled ffmpeg for compositing and encoding. H.264 (x264), H.265 (x265) or AV1 (SVT-AV1) at a constant quality with a bitrate cap, in three presets | Deterministic, faster than real time at 1080p, same renderer as preview; going through main would cap export at about real time. The cap gives every export a size limit known in advance. Over a video background H.265 makes files about 40 % smaller and plays on most TVs since about 2016 and on Apple devices; AV1 makes them about a quarter smaller and needs newer devices to play. Both export slower than H.264. VP9/WebM (2.5× slower than x264, uneven support on TVs and in video editors) was left out |
| Render queue | Every export goes through one queue in main, rendered one at a time from the project as last saved, at a lower process priority; kept in userData | Renders go on while other songs are edited or their projects are closed, and a library can be queued at once |
| Languages | Western scripts in v1; CJK-ready model | Keeps v1 layout simple without painting the format into a corner |
| Audio | Web Audio; our own AudioWorklet holds the PCM and drives Rubber Band (built from upstream to WASM, C API); latency compensation and calibration | Slowed, pitch-preserved playback for accurate tapping, with an exact song-position clock. Upstream is GPL-2.0-or-later; the `rubberband-wasm` wrapper used before said GPLv2 only, which a GPL-3.0 app can't ship |
| Project format | Project folder with versioned `project.json` | Human-readable, diffable, robust to crashes; zip it for sharing |
| Interchange | YouTube Movie Maker: `.rzmmpj` import, `.rzlrc` import + export | The files KaddaOKTools hands its songs over in, so those songs move over, and timing can go back |
| Paging | Auto paging with overrides that survive re-alignment | Works out of the box, fixable when the algorithm is wrong |
| Styling | The project keeps its own copy of the style, made from a JSON preset; singer colors derive from it; no per-line styles in v1 | A project renders the same on any machine and after presets change; presets stay shareable files without style-inheritance complexity |
| UX flow | New-project wizard, then one main workspace | Guided setup; no tab-hopping while fixing timing |
| Release | GitHub Actions + electron-builder, unsigned (ad-hoc signed on macOS); a quiet public beta (v0.x) before 1.0; GitHub Releases and an AUR `-bin` package; the app only tells users about new versions | No cost or secrets before there is an audience. Outside users' reports decide what comes after the beta; 1.0 waits until they have run it on Windows and macOS and the project format has stayed stable |
| Feedback | A rotating log file; "Report a problem…" shows what it will send, then opens a prefilled GitHub issue; issue forms; no telemetry | Problems on machines we can't reproduce on need their context, and nothing leaves the machine without the user seeing it |
| Testing | Layered: core unit tests, golden frames, alignment benchmark, one e2e path | Timing math, the `.rzlrc` reader and wipe rendering are where silent bugs hide |

## 3. Architecture

### Processes

```
┌──────────────────────── Electron main ────────────────────────┐
│ windows · project folder I/O · render queue · model downloads │
│ ffmpeg decode/peaks · export orchestration (progress, cancel) │
└───────┬──────────────────┬──────────────────┬─────────────────┘
        │ IPC              │ postMessage      │ IPC (control only)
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
apps/site/         the landing page on GitHub Pages: static HTML, Tailwind and a little TypeScript (no Vue)
packages/core/     model, commands + undo, paging, syllabification, timing ops (no Vue, no DOM)
packages/render/   layout and Canvas/WebGL drawing of the lyrics overlay (no Vue)
packages/ml/       CTC alignment, tokenizer, model registry (the worker entry is apps/desktop/src/ml-worker)
packages/rubberband/  upstream Rubber Band built to WASM (committed, with its build script) and our loader
packaging/aur/     the lyra-studio-bin PKGBUILD
fixtures/          short freely licensed songs, golden frames
```

Dependency rule: `render` depends on `core`; `desktop` depends on everything; `ml` depends on no workspace package (core turns the project into plain alignment units of the same shape); `site` depends on none. Only `apps/desktop` imports Vue.

Package scope is `@lyra/*`. Workspace packages export their TypeScript source (`"exports": {".": "./src/index.ts"}`) and appear in `apps/desktop`'s devDependencies, so electron-vite bundles them; they are never loaded as `.ts` at runtime.

### Data model (`packages/core`)

```ts
type Ms = number;    // integer milliseconds from the start of the original audio
type Color = string; // #rrggbb or #rrggbbaa

interface Project {
  schemaVersion: 2;
  meta: { title: string; artist: string; language: 'en' | 'de' };
  audio: { original: MediaRef | null; instrumental?: MediaRef; vocals?: MediaRef };
  singers: Singer[];   // at least one
  lines: Line[];
  paging: Paging;
  style: Style;        // the project's own copy, made from a preset
  background: Background;
}

interface WipeColors { unsungFill: Color; unsungOutline: Color; sungFill: Color; sungOutline: Color }
interface Singer {
  id: string; name: string; colors?: Partial<WipeColors>;
  // With singers apart: their own font and alignment over the style's, and where their box was moved to
  // (fractions of the frame: where its lines line up, and its top in the upper half or last baseline in the lower).
  font?: Partial<Style['font']>; align?: 'left' | 'center' | 'right'; place?: { x: number; y: number };
}
interface Line {
  id: string;
  singerId: string;
  backing?: true;      // backing vocals; left out for lead lines
  words: Word[];
}
interface Word { id: string; syllables: Syllable[] }
interface Syllable {
  id: string;
  text: string;
  start: Ms | null;    // null = not timed yet
  end: Ms | null;
  singerId?: string;   // overrides the line's singer
  ruby?: string;       // reserved for furigana
}

interface Paging {
  mode: 'pageSwap' | 'rolling';
  linesPerPage: 1 | 2 | 3 | 4;
  breakOnGapMs: Ms;    // start a new page after an instrumental gap this long
  leadInMs: Ms;        // show a page this long before its first syllable
  tailMs: Ms;          // keep it this long after its last, unless the next page needs the screen
  singers?: 'together' | 'apart';  // apart: a box per singer, paged on its own; left out: together
  overrides: PageOverride[];
}

// Anchored to line IDs, not times, so overrides survive re-alignment.
type PageOverride =
  | { kind: 'breakBefore'; lineId: string }
  | { kind: 'noBreakBefore'; lineId: string }
  | { kind: 'showAt'; lineId: string; at: Ms }
  | { kind: 'clearAt'; lineId: string; at: Ms };

interface Style {
  presetId: string;    // the preset it was made from; the UI marks it edited when it differs
  font: { family: string; weight: number; size: number };  // size: a fraction of the frame height
  outline: number; lineSpacing: number; margin: number; sideMargin: number;
  position: 'bottom' | 'center' | 'top';
  align?: 'left' | 'center' | 'right';  // left out: centered
  fadeMs: Ms;
  colors: WipeColors;  // what singers' colors derive from
  wipe: 'syllable' | 'word' | 'line';
  softEdge: boolean;
  singerNames: boolean;
  titleCard: boolean;
  countdown: { enabled: boolean; afterGapMs: Ms };
  backing: { position: 'top' | 'aboveLead'; scale: number; italic: boolean; glow: boolean;
             colors: Partial<WipeColors> };
}

// Pictures and videos fill the frame (cropped to fit); videos loop. A generated background is drawn
// over the color. `color` stays for switching back.
type Background =
  | { kind: 'color'; color: Color; dim: number }
  | { kind: 'image'; color: Color; dim: number; media: { path: string; width: number; height: number } }
  | { kind: 'video'; color: Color; dim: number; media: { path: string; width: number; height: number; durationMs: Ms } }
  | { kind: 'generated'; color: Color; dim: number; generated: Generated };

interface Generated {
  pattern: 'flow' | 'aurora' | 'bokeh' | 'waves' | 'stars';
  colors?: [Color, Color];  // the light's colors; the first two singers' sung colors when left out
  speed: number;            // 1 = the pattern's own pace
  followSinging: boolean;   // light up as lines and syllables start, calm down while nobody sings
}
```

Rules:

- The Zod schemas in `model/schema.ts` are the source of truth: the types are inferred from them, and `project.json` is validated against them on load.
- The document is immutable. Every edit is a `Command` run through `produceWithPatches`. Patches feed the undo stack, and consecutive patches from one drag gesture are merged into a single undo step.
- Pinia holds the current document in a `shallowRef` plus a version counter. Large or hot data (waveform peaks, playhead) stays outside Vue reactivity.
- `schemaVersion` and a migration chain exist from the first commit. v1 → v2 replaced `themeId` with the Classic style and gave the background a `dim`. A project is backed up as `project.json.v1.bak` before it is migrated.
- Lines are timed in two tracks: the lead lines in order, and the backing lines in order. Syllables within a track never overlap, but the tracks overlap each other. Automatic timing aligns the lead track only; backing vocals are tapped.
- A syllable's singer is its own `singerId`, or else its line's. Giving syllables to another singer sets theirs; a line whose syllables all end up with one singer becomes that singer's line, and setting a line's singer clears its syllables' own. The lyrics text only names line singers, so editing the lyrics keeps syllables' singers by position.
- Lyrics name their singers and mark backing vocals: a line `[Mira]` sets the singer of the lines below it (creating singers by name, matched case-insensitively), and a line wholly in parentheses is backing vocals. A name before the first line takes the place of a new project's untouched "Singer 1".

### Paging (`placeLines`)

`placeLines(lines, paging, singerIds)` says where and when every line is on screen: a `Placement` per line with its track, box, slot (row), `showAt`, `clearAt`, page, and the line its overrides are keyed by. The renderer, the lyrics panel's page dividers and the timeline's Screen lane all read it.

- **Page swap:** the lead lines are grouped into pages of up to `linesPerPage`, with a new page after an instrumental gap of at least `breakOnGapMs`. A page appears `leadInMs` before its first syllable and clears `tailMs` after its last, or as the next page needs the screen.
- **Rolling:** lines fill the slots from top to bottom, and each sung line makes way for the line `linesPerPage` after it, so there is always a line to read ahead. A run of lines between two breaks starts with its first lines appearing together, like a page, and its last lines clear together.
- **Singers apart:** each singer with lead lines gets a box, in the singers' order (the order of the timeline lanes), and a line goes in its line singer's box. Each box pages or rolls its singer's lines on its own, so it waits only for its own lines, and one singer's next page can show while another is still singing; when singers switch every line, one box holds lines 1 and 3, the other 2 and 4. Pages are numbered in singing order of their first lines. Singers still take turns in one lead order. A box can have its singer's own look and be moved (see Rendering).
- **Backing lines** come and go on their own: each appears `leadInMs` before its first syllable and clears `tailMs` after its last. Backing lines on screen at the same time take turns between two rows.
- **Overrides:** `breakBefore` and `noBreakBefore` start or join a page at a line. `showAt` and `clearAt` replace the computed times, keyed by a page's first line in page-swap mode and by the line itself otherwise. The line inspector and the timeline set them; "Automatic times" removes them.

### YouTube Movie Maker files (`packages/core/src/interop`)

Neither format is documented. What follows was learned from KaddaOKTools (MIT licensed), which reads and writes both, and from the files of about 80 hand-timed songs. Core reads and writes the text; main decodes and encodes the bytes, as the encodings vary: lyrics are UTF-16 with a byte order mark, while projects also turn up as UTF-8 or in the Windows code page while declaring UTF-16.

- **`.rzlrc` (timed lyrics):** one or more `<Lyric>` layers, each `<item dStartTime dEndTime>` a line in seconds. Its text marks where each piece ends: `Sun<10.38>ny ` ends "Sun" at 10.38, where "ny" starts, and `<10.38+0.5>` leaves a half-second rest before the next piece. Whitespace separates words, and the pieces of a word are its syllables.
- **Layers:** projects spread a song over several. Copies of a layer (for effects) repeat its lines at the same times and are dropped; layers taking every other page are merged by time; lines wholly in parentheses (usually a "Top" layer) become backing vocals.
- **Track order:** where a line ends after the next one in its track starts, its last syllable is cut back to that start. A lead line that starts while the line before is still being sung becomes backing vocals; one that overlaps in both tracks comes in untimed. The import report counts each case.
- **Colors and font:** the first layer's sung and unsung fill and outline (BGR numbers) and font name go into the project's style, the background color into its background.
- **`.rzmmpj` (project):** `<line eLine=…>` tracks, fixed per role: 2 the song, 46 the instrumental, 47 the vocals, 15 the background, 4 the lyrics. KaddaOKTools places the audio 0.1 s after the lyrics on the YTMM timeline; the lyrics are timed against the audio file itself, so the import keeps their times.
- **Moved files:** a project names its files by the paths they had where it was saved, usually another computer's Windows paths. Each is looked for by its last folders and name under the project's folder and up to five folders above it, longest match first; at least the folder it is in has to match. Files that aren't found or can't be used are reported and left out.
- **Export:** lead lines go in one layer and backing vocals, in parentheses, in a second one placed at the top, with the layer settings KaddaOKTools writes for a new file. Times are rounded to hundredths of a second, rests get `+`, and lines that aren't fully timed are left out and counted.

### Project folder

```
MySong.lyra/
  project.json
  media/        original audio and background image/video, copied in on import
  stems/        vocal and instrumental stems, copied in on import
  cache/        waveform peaks, 16 kHz decodes, alignment emissions, background video previews (safe to delete)
```

On macOS the folder is registered as a document package so Finder shows it as a single file. "Export archive" zips the folder for sharing, without `cache/`.

### Rendering

- `packages/render` draws the lyrics overlay as a pure function of `(project, t, width, height)`: `layoutOverlay` lays the placed lines out once per project change, and each frame draws the layout at `t`. Preview and export both call it, so they cannot drift apart.
- **Layout:** the lead lines sit at the bottom, center or top, on the left or right margin or centered, and never past the side margins (a line too wide shrinks to fit). With singers apart, the lead block is a box of slots per singer, one under the other with half a line between them; a box's lines keep their places whatever the other boxes show, and a singer name goes above each of its pages. A box takes its singer's own font, text size and alignment, and a box that was moved goes where it was put while the others stack without it: it keeps its top in the upper half of the frame and its last baseline in the lower half, so a bigger text size grows it away from the edge. Backing lines keep the style's look. Backing lines sit at the top of the frame or just above the lead lines, smaller and optionally italic, with an optional glow in the sung color. With more than one singer, a singer's name can go above a line where the singer changes, lined up with it. A title card shows the title and artist before the first lines, and countdown dots run down to the first syllable after a long gap, before the name when the lines are left-aligned.
- **Overlapping boxes:** `boxConflicts` finds where a singer's lines (with their outline, the name above and the countdown) overlap another singer's while both are on screen, as stretches of time. The editor marks those boxes; the export draws nothing of it.
- **Wipe:** through each syllable at its own pace, across each word, or across the whole line, with an optional soft edge (a 0.25 em gradient at the wipe front).
- **Singer colors:** a singer without colors of their own gets the style's colors with their hues turned in OKLCH, which keeps how light each color looks: the first singer keeps the style's colors, and the next ones get rose, green, amber and so on. A singer who picks a sung color gets the rest turned to its hue instead, so an outline in a dark tint becomes a darker shade of it. Colors a singer sets are used as they are, and greys stay grey. Backing lines take the backing colors in their singer's hue. A line more than one singer sings changes colors where the singer changes (within a word at the syllable edge, between words in the middle of the space), and the name above it stays the line's singer. Colors are derived when drawing, not stored, so they follow preset changes.
- **Presets** are JSON: the built-in ones (Classic, Lantern, Neon, Paper) in `packages/core/src/style/presets`, the user's own as one file each in `userData/presets`, both validated by `PresetSchema`. Applying a preset copies its style, and its background color and dim, into the project as one undo step; a preset is shared by copying its file.
- **Preview:** the overlay canvas sits above an `<img>` or `<video>` background and a dim layer, driven by the audio clock. A video follows the transport (at the playback rate, looped, re-seeking when it drifts by more than 150 ms). It plays from a preview copy in `cache/` (H.264, 960 px wide, a keyframe every second, no audio), so any format seeks smoothly.
- **Export:** a hidden window steps `t = n / fps`, draws on an `OffscreenCanvas`, reads back RGBA, and its preload writes the frames to ffmpeg's stdin (`-f rawvideo -pix_fmt rgba`) with backpressure. Frames that don't change (no wipe in progress) are repeated without redrawing. ffmpeg loops the background (`-loop 1` for a picture, `-stream_loop -1` for the original video file), scales it to cover the frame and crops it, dims it, overlays the lyrics in RGB, converts once to BT.709 YUV (avoiding ffmpeg's default BT.601 color shift), muxes the instrumental and encodes H.264 (x264) + AAC into MP4.
- **Generated backgrounds** are WebGL2 fragment shaders (`packages/render/src/shaders.ts`): light in two colors over the background color, as a function of the song time, so preview and export agree frame for frame. With "Follow the singing" the light flashes as a line (and, less, a syllable) starts and calms down while nobody sings; this is computed from the timing alone, so an exported video shows the singing even without the vocals. Positions are measured in frame heights and randomness comes from integer hashes, so a pattern looks the same at any size and on any GPU. Soft patterns are drawn at most 360 px high (waves and stars 720 px) and scaled up: they look the same and draw many times faster, which matters with software WebGL. The preview draws them on a canvas under the lyrics; the export window draws them under each frame (every frame then changes, so none are reused) and ffmpeg only gets the color underneath. Without WebGL2 the background color is used, with a note in the preview.
- In production the renderer is served from a privileged `lyra-app://` scheme, because `fetch()` of WASM and AudioWorklet module loading don't work reliably from `file://`. Project media is served through `lyra-media://`, which is restricted to the open project folder; the CSP allows it for images and media only.
- **Fonts:** six bundled OFL variable fonts (Noto Sans, Inter, Montserrat, Nunito, Oswald, Playfair Display), registered as "Lyra *Name*", plus the fonts installed on the computer (listed with `queryLocalFonts()`). A project whose font isn't installed shows a warning and is drawn in Noto Sans. Both windows load the project's faces before laying out, so text is measured in the right font.

### Render queue (`apps/desktop/src/main/export`)

- **What a render is:** a project folder, the export settings, the output file and the video's length. The renderer refers to renders by id only; projects come from the window's own project or a folder dialog, and outputs from main's save dialog.
- **One at a time:** the next waiting render starts when one ends, unless the queue is paused ("Pause after this one"). A render reads `project.json` when its turn comes, so edits saved meanwhile are in it. A failure keeps its reason and the queue moves on; failed and cancelled renders can be retried, waiting ones moved up or down.
- **Lower priority:** the export window's renderer process and ffmpeg run below normal priority, so editing stays smooth; an idle machine still renders at full speed.
- **Moved projects:** renaming a project folder after its song, or saving it elsewhere, updates its queued renders.
- **Saved list:** `render-queue.json` in userData, validated on load, with at most 50 finished renders. After a restart, waiting renders come back paused until Start; one cut off by a quit or a crash waits again and starts over, and its unfinished file is removed.
- **Quitting:** closing the last window (Windows, Linux) or quitting while a render runs asks whether to keep rendering or quit.
- **Quality presets:** a constant quality (crf) with a bitrate cap at YouTube's recommended upload rates (720p 5, 1080p 8, 1440p 16, 4K 40 Mbit/s at 25 or 30 fps, half as much again at 60 fps). Small halves the cap (AAC 128k), Standard uses it (192k) and High doubles it (256k). Lyrics on a color or a generated background come out far below the cap; a busy video background gets close. The Render tab shows the limit, the finished render its real size.
- **Codecs:** H.264 (x264 `medium`; CRF 23, 18, 16) plays everywhere and is the default.
  - H.265 (x265 `medium`; CRF 22, 17, 15) caps at 70 % of H.264's rates. It logs errors only (x265 logs past ffmpeg's `-loglevel`) and is tagged `hvc1`, which Apple's players need (ffmpeg's default is `hev1`).
  - AV1 (SVT-AV1 preset 8; CRF 42, 28, 22) caps at 80 %. `mbr-overshoot-pct=0` holds it to the cap, which it otherwise overshoots by up to half on noise. It is tuned for the eye (`tune=0`) and gives flat and dark areas more bits (`enable-variance-boost=1`, `luminance-qp-bias=50`); by default it smoothed faces in a dimmed video background visibly.
  - The CRFs were matched to x264's on real footage: 15 s of a 1080p web video enlarged to 1440p, dimmed by 60 % under lyrics, scored by VMAF as is and with both sides brightened 2.5× (so detail lost in the dark counts), and checked by eye on a face. For the same quality H.265 needed about 60 % of x264's bitrate and AV1 about 75 %, hence their caps. A first calibration on synthetic clips (a fractal, film grain) had rated AV1 far better than it looked on real video.
  - Over a still picture or a color the three come out about the same size: the picture costs little after the first frame, and at Small the audio is a large share of the file.
  - All go into MP4 with AAC, 8-bit 4:2:0 in BT.709.
- **Settings:** resolution, frame rate and quality are remembered between exports (`settings.json`); the audio is chosen per project, the instrumental when there is one.

### Audio

- ffmpeg decodes any input to PCM; waveform peaks are computed once and cached.
- Playback uses Web Audio. Our own AudioWorklet holds the decoded PCM and drives Rubber Band through its C API for 25–100% speed with pitch preserved. Because the worklet knows exactly which input frames it has consumed, it can report the song position precisely; a pass-through stretcher node could not.
- Rubber Band comes from upstream (GPL-2.0-or-later), compiled to WASM by `packages/rubberband/build/build.sh` in a pinned Emscripten image. The `.wasm` is committed with its sha256, and CI rebuilds it to check that it matches.
- A gain node after the player sets the playback volume and mute, remembered per machine (`settings.json`). Exports aren't affected.
- The player holds the song and its stems as tracks, mixed at their gains before the stretcher, so they all play on the song's clock and through one Rubber Band. A gain glides to a new value over 20 ms, so a change doesn't click; at a reduced speed it is heard after the stretcher's delay. The song sets the length; a stem shorter than it is silent past its end.
- The **vocal balance** (per machine, like the volume) goes from the instrumental alone (−1) through the song as it is (0) to the vocals alone (1): toward either end the song fades into that stem, which takes the other part down with it (at −0.4 the vocals are at 60 %, at 0.3 the music at 70 %), and the default is the song itself, not the stems added up. It goes only as far as the project's stems: with the vocals alone, from the song to the vocals. A drag or click within 5 % of the song snaps to it, so the middle is easy to come back to; the arrow keys step through it by 1 %. A stem is decoded and loaded into the player the first time the balance needs it, which plays the song until then; one that can't be played shows an error and isn't tried again until the stems change.
- The worklet can loop a stretch of the song: a stream started before the loop's end jumps back to its start on reaching it (with a fade over one render quantum on each side) and reports the clock at every jump. The transport keeps the loop like the speed.
- Tap time = `AudioContext.currentTime − outputLatency − calibrationOffset`, mapped back through the playback rate to song time. A one-time "tap to the beat" calibration is stored per machine.
- The worklet's clock reports carry the context time they were rendered at, which is heard an output latency later. Taps map through what was heard; the playhead and the preview stay where a play starts until it is heard, rather than showing the song where it was before for that latency.
- Default keys match KaddaOKTools: `→` starts the next syllable, `↓` ends the current one without starting the next.

### ML pipeline (`packages/ml`)

There is no stem separation: users import the stems they made with a tool of their choice (e.g. Ultimate Vocal Remover), in the wizard's first step or later under Audio files. The wizard asks for each file and never guesses from file names; a stem whose length differs from the song's by more than 0.5 s gets a warning. The instrumental goes into the exported video; the vocals feed the alignment.

1. **Emissions.** Main decodes the vocal stem (or, with a warning, the full mix) to 16 kHz mono. The ml-worker (`utilityProcess`, onnxruntime-node) runs a wav2vec2 CTC model over the whole song in fixed windows with context and caches the per-frame log-probabilities (20 ms frames) in `cache/align/`. Execution providers: WebGPU (experimental) with a CPU fallback, or the CPU only (a setting); a crash on WebGPU retries once on the CPU, and later jobs stay there. The worker starts on first use and exits after a minute without work, so the model's memory is only held while timing is in use.
2. **Alignment.** The lyric characters are mapped to the model's vocabulary (case, accents and expansions such as ß→ss driven by its `vocab.json`) and force-aligned with Viterbi. Syllable starts come from their first character; within a line a syllable ends where the next starts, and a line's last syllable ends a short tail after its last character. Syllables without letters (digits, symbols) get zero length next to a sung neighbour and are flagged.
3. **Anchors.** Timed syllables that are not being re-timed are anchors: each run of syllables between two anchors is aligned only within the audio between them, against a slice of the cached emissions, so re-timing a few lines takes milliseconds.
4. **Flags.** Each syllable gets a confidence from the probabilities of its characters. Misplaced syllables mostly come in runs, though: a line the model couldn't hear gets stretched over music it doesn't belong to, sometimes with confident characters. So a syllable is flagged when its confidence is below 0.02, or when its line averages more than 800 ms per syllable. Flags show in the lyrics panel and on the timeline while the syllable keeps its aligned times (stored in `cache/align/flags.json`, so undoing an edit brings a flag back); "Next flagged" walks through them.
5. **Models** download on first use into the user data directory, from our own int8 conversions on Hugging Face (`thkzt/lyra-studio-models`, made with `spikes/ml-feasibility/python`), pinned to a commit and checked by sha256. Their license, size and source are shown before download. English defaults to wav2vec2 large, with base as a lighter choice; German uses jonatasgrosman's XLSR-53 fine-tune. Int8 models run on the CPU, since they are several times slower on WebGPU. Each model has its own onset offset and line tail, tuned on the evaluation below.

**Evaluation** (`packages/ml/eval`, 38 hand-timed songs with UVR vocal stems: 26 German, 12 English). Share of syllable starts within 300 ms of the hand timing, aligning each whole song in one run:

| Model | English songs | German songs | CPU memory | CPU time, 4-min song |
|---|---|---|---|---|
| English large int8 (default) | 92 % | 63 % | 1.7 GB | ~18 s |
| English base | 88 % | 62 % | 1.2 GB | ~11 s |
| German XLSR-53 int8 | 83 % | 81 % | 1.9 GB | ~18 s |

Int8 and float versions score the same. On the full mix instead of the vocal stem, the large models drop to 72 % (English) and 66 % (German). With the English models' 50 ms onset offset, 77 % of English syllables start within 100 ms. Errors cluster at the song's edges and in lines the model can't hear. The flags catch 91 % (English large) and 78 % (German) of the syllables more than 300 ms off, while flagging 29 % and 37 % of all syllables.

Jobs report progress and can be cancelled. Results arrive as one undoable command. The wizard times every untimed syllable; in the workspace, re-timing acts on the selected lines and replaces their timing.

### UX

The look is shadcn's, dark only (zinc neutrals, one violet primary): Tailwind CSS v4 with shadcn-vue components on reka-ui primitives, generated into `components/ui`. The Geist fonts and Lucide icons are bundled locally because the CSP allows no CDN.

- **Start screen:** new or open a project, import a YouTube Movie Maker project, and the recently opened projects with their timing status, length and last edit. Main keeps the list (`recent-projects.json` in userData); the editor can only open a folder that is on it. An import names the new project after the song and opens it with a report of each file found or missing, the changes made to keep the lines in order, and the guessed language to confirm.
- **New-project wizard:** a card with four steps: the song and optionally its vocal and instrumental stems (each with a small waveform), the lyrics (with a hint for `[Name]` and `(backing)` lines), the suggested syllable splits, then an automatic draft (or tapping in the editor). The wizard asks for every file; it never guesses from the folder contents (a known KaddaOKTools annoyance). Its lyrics step can also take timed lyrics from an `.rzlrc`. "Edit lyrics…" reopens it at the lyrics step, closable.
- **Where projects go:** New project asks nothing. It starts as `Untitled.lyra` in the folder used last for projects (at first `Documents/Lyra Studio`). The song's tags fill in an empty title and artist, the song step's "Save to" moves the project elsewhere, and leaving a wizard step (or closing the window) renames the folder after the song, `Artist - Title.lyra`, with the characters no platform allows in a file name left out and a number added if the name is taken. Once the editor opens, the folder keeps its name. A new project left untouched (no song, lyrics, title or artist, nothing else in its folder) is deleted again when it is closed.
- **Render queue:** a top bar button, shown while the queue has renders, with the running render's percentage or the number waiting; it and the menu's "Render queue…" open a dialog with the list and "Add projects…", which queues several project folders with the same video settings, their videos named after them in one folder.
- **Help and updates:** the menu's Help group has "Report a problem…" (a dialog shows the version, system, execution provider and the last log lines, with the home folder as `~`, then opens a prefilled GitHub issue to review), "Open log folder", "About Lyra Studio" (versions, license, third-party licenses) and "Check for updates on start". macOS gets a real app menu with the same Help items. When a newer release is out, a slim banner offers "Download" (the release page) and "Dismiss" (for that version).
- **Workspace:** a top bar (save state, undo, edit lyrics, audio files, export) and three tabs (keys 1–3).
  - *Edit*: the lyrics panel (page dividers, a dot in each line's singer color, syllables another singer sings underlined in theirs, backing lines indented in italics), the preview with transport (position, mute and volume, the vocal balance in a popover where the project has stems, speed), an inspector for the selected lines, and the waveform timeline. The inspector taps, auto-times, clears and finds the next flagged syllable; sets the lines' singer and whether they are backing vocals; and shows one line's time on screen, with a switch to start a new page there. The timeline has a lane for backing lines above the lead lines, which get a lane per singer once there are several, blocks in their singer's color, and a Screen lane whose bar ends drag to move when a page shows or clears (double-click resets). Double-clicking a syllable (on the timeline or in the lyrics) selects its word, triple-clicking its line; right-clicking one (or a Screen bar, for its line) opens a menu for the selection it is in, or selects it first: fine-tune, tap from here, auto-time the lines (at once with the vocal stem where there is one and the model picked last, its progress and result in the inspector; without a downloaded model the Automatic timing dialog opens), clear, select the word or line, the singer and backing vocals. A press becomes a drag after 4 px: mostly sideways moves the timing, mostly up or down moves the lead syllables to the singer whose lane it is dropped on, keeping their timing (the dragged blocks show in that lane until then).
  - *Syllable timing* (F, the inspector or the right-click menu, on the selection's first timed syllable): a dialog showing the waveform of the syllable's line, gained to the loudest part in view, with its syllables' blocks below. It loops the line, from a second before it to a second after (the pre- and post-roll), at a reduced speed, from the vocal stem where there is one (the editor's vocal balance comes back when it closes): a syllable alone goes by too fast to judge; the rolls, the speed and the source are remembered per machine. The start and end move by dragging their handles, by ±10 ms buttons (Shift: 1 ms) and the arrow keys (Shift for the end), or by typing a time; a touching neighbour moves along unless Alt is held. ↑/↓ step through the syllables. The edits are one open gesture: Apply closes it as one undo step, Cancel and Reset discard it (`History.discardGesture`), so nothing is left to redo.
  - *Style*: on the left the preset (built-in or the user's own, "Save preset…"), the font, the singers (name, four colors, remove, add), the wipe and the layout (page swap or rolling, lines on screen, position, alignment, singers together or apart with more than one singer, singer names). With singers apart, a row per singer opens a popover with their box's own font, size and alignment, says when the box was moved and puts it back, and shows a badge when it overlaps another singer's lines. The preview then shows the boxes: drag one to move it (it snaps to the middle and the margins of the frame and to the other boxes; Shift moves it freely; one undo step), or focus it and use the arrow keys; a double-click puts it back with the others. A box that overlaps another singer's lines is outlined in red, with a badge whose popover lists when, each with "Go there". On the right the background (a color, a picture, a video, or a generated pattern with its light colors, speed and "Follow the singing"; and dim), the title card and countdown, and the look of backing vocals. Every change is undoable.
  - *Render*: on the left the export settings (resolution, frame rate, quality, codec with a note on where it plays, audio), the length, size and size limit, "Export…" ("Add to queue…" while the queue is busy or paused) and the timed lyrics as an `.rzlrc` for YouTube Movie Maker. On the right the render queue: each render's settings and file, the running one's progress, time left and speed, the finished ones' size and time.

## 4. Milestones

| | Goal | Exit criteria |
|---|---|---|
| M0 | ML spike (1–2 days, Linux) | Done (`spikes/ml-feasibility`): separation and CTC alignment run in onnxruntime-node, also in a `utilityProcess`. Separation was then dropped in favour of the user's own stems. |
| M1 | Vertical slice, no ML in the app | Monorepo, CI (lint, unit tests). Core model with undo. Project folder I/O. Load audio, paste lyrics, syllable splits, tap-timing at reduced speed, waveform dragging, auto-paged preview with the default theme, MP4 export on a solid background. First golden-frame tests. |
| M2 | Automatic timing | Stem import, ml-worker, model download manager, alignment with anchors and confidence flags, background jobs in the wizard and workspace with progress and cancel. Evaluation on hand-timed songs decides the shipped models. Alignment benchmark in CI (CPU). |
| M3 | Paging and styling | Page overrides, page-swap and rolling modes, the Style tab with JSON presets and the user's own, fonts, per-singer colors, backing vocals, image/video backgrounds, title card, countdown dots, per-line singer picker. |
| M4 | YouTube Movie Maker interop | `.rzmmpj` import (song, stems, background, lyrics, colors and font, with moved files found again) and `.rzlrc` import and export. Every hand-timed song of the evaluation library reads, keeps its tracks in order and survives a write and read. |
| M5 | Export options and render queue | 1440p and 4K, Small/Standard/High quality with a size limit shown before export, H.264, H.265 or AV1, remembered settings, and a render queue in main: one at a time at a lower priority, several projects at once, pause, cancel, retry and reorder, kept across a restart (paused) with a prompt before quitting while it renders. |
| M6 | Public beta | Rubber Band built from upstream. Log file, "Report a problem…", About, the macOS app menu and the update notice. electron-builder on a GitHub Actions matrix, started by the release workflow on the new tag: Windows NSIS + portable zip, macOS arm64 dmg (ad-hoc signed), Linux AppImage + .deb, checksums, and the AUR `lyra-studio-bin` bumped by CI. Every build passes a packaged smoke test on its OS and is tried by hand on Windows, an Apple Silicon Mac and Linux. README with unsigned-install steps and system requirements, `docs/guide.md`, issue forms. The repo goes public with the first public release (v0.x, beta). |

## 5. Testing

- **Unit (Vitest):** timing commands and undo, the player's mixer (gains, gliding, short stems) and the vocal balance's gains, the v1 → v2 migration, paging and placement in both modes with singers together and apart, alignment, the stack of singers' boxes with their own looks, moved boxes and where they overlap, snapping a moved box, lyrics with singers and backing lines, singers per syllable, singer colors, syllabification, CTC Viterbi and the alignment rules, the ffmpeg arguments for backgrounds, each quality preset and each codec, the bitrate caps and size limits, the render queue's rules (order, pause, cancel, failure, retry, moves, saved list), reading `.rzlrc` layers, rests and overlaps, `.rzlrc` write → read round trips, finding the moved files of a project, the Rubber Band WASM (stretching a sine to twice its length at the same pitch), log rotation and the problem report's URL, and the update check's version compare. Unit tests run on Linux, Windows and macOS; the rest runs on Linux.
- **Golden frames:** render frames at fixed timestamps in headless Electron and pixel-diff against stored baselines (with a small tolerance for font anti-aliasing differences between operating systems): the Classic paged wipe, and each style option (rolling, three lines at the top, word and line wipe, soft edge, title card, countdown, singer names, singers apart, left and right alignment, a moved singer's box in a font of its own, backing lines with and without glow, a line two singers sing, with and without the soft edge), and each generated background (with a looser tolerance, as software WebGL may round differently on another CPU).
- **Alignment benchmark** (`pnpm --filter @lyra/ml bench`): a freely licensed song from JamendoLyrics with annotated word onsets, downloaded pinned by sha256 rather than committed, runs in CI on the CPU with the default model. It fails above a 75 ms median or 200 ms p90 word onset error (the default model measures 41 and 107 ms), or on an unflagged line start more than 1 s off (whole-song alignment can place the first words in an intro, but must flag them). Accuracy on real songs is measured locally against hand-timed projects (`packages/ml/eval`), which stay out of the repository.
- **ML integration:** a tiny generated ONNX model (a few KB) is served from a local HTTP server in the e2e tests, so they exercise the download, the real worker and the wizard and workspace flows without the network and stay fast.
- **End-to-end (Playwright for Electron):** the path from the wizard to an exported MP4, plus the workspace flows: tapping, automatic timing, the Style tab and presets (and singers apart, saved with the project), singer boxes (their own look, dragged, nudged, undone and put back, and the warning where they overlap), backgrounds (checked in exported frames with ffmpeg), the Edit tab's singer, backing and page controls, the right-click menu, fine-tuning a syllable (nudged, typed and dragged ends, Cancel and one undo step, the loop's playback), dragging syllables, words and lines between singer lanes, YouTube Movie Maker import and export, and the render queue (1440p, 4K, H.265 and AV1 exports, adding project folders, closing while it renders, coming back paused after a restart), the playback volume and mute (the output gain, and remembered after a restart), the vocal balance (the player's mix of constant tracks in an OfflineAudioContext; how far it goes with one stem and with both, the stem loaded when first needed, double-click back to the song, remembered after a restart, and set aside while fine-tuning), the problem report, About and the update banner.
- **Packaged smoke test** (`e2e/smoke.spec.ts`, on each OS against the unpacked build, and in releases against the installers' build with the tag's version): About shows the version, a project is made from a generated song (through the bundled ffprobe and ffmpeg), the tiny model times it (onnxruntime from `app.asar.unpacked`), half-speed playback moves the clock at about half rate (the Rubber Band WASM loads from the asar), and a 5 s 720p export passes ffprobe. The packaged app keeps Electron's Node inspector fuse on so Playwright can drive it. CI runs it, with the unit tests, on all three systems for every pull request and push.

## 6. Risks and open questions

- **Model licenses.** Meta's MMS alignment weights are CC-BY-NC-4.0, which conflicts with users making commercial karaoke videos, so they are excluded. The shipped models are Apache-2.0 wav2vec2 models: `facebook/wav2vec2-base-960h`, `facebook/wav2vec2-large-960h-lv60-self` and `jonatasgrosman/wav2vec2-large-xlsr-53-german`. Our conversions are hosted with a model card that credits the authors and states the changes (ONNX, int8).
- **Alignment without a vocal stem.** Allowed, with a warning: on the full mix, 66–72 % of syllables land within 300 ms instead of 81–92 % on the vocal stem.
- **Interjections and ad-libs** that aren't in the lyrics pull nearby words toward them. Anchors and confidence flags limit the damage; re-tapping a line stays one key away.
- **Rubber Band wrapper license.** Upstream Rubber Band is GPL-2.0-or-later, but the `rubberband-wasm` wrapper says "GPLv2" without "or later". Resolved in M6 by building upstream Rubber Band 4.0.0 to WASM with our own loader (`packages/rubberband`), taking nothing from the wrapper. 4.0.0 keeps 3.3.0's start pad and delay: the player clock's measured errors didn't change (−6 to 0 ms with the finer engine, −7 to −5 ms with the faster one).
- **Unsigned installers.** Windows SmartScreen asks for "More info → Run anyway". On macOS the app is only ad-hoc signed: users allow it under Privacy & Security ("Open Anyway"), since macOS 15 no longer offers a right-click bypass. The README walks through both.
- **Linux sandbox.** Ubuntu 24.04 restricts unprivileged user namespaces through AppArmor, which Chromium's sandbox needs. electron-builder's .deb installs an AppArmor profile for the app there (and makes `chrome-sandbox` SUID only where user namespaces don't work), so the README sends Ubuntu users to the .deb; the AppImage would need `--no-sandbox`. Not yet tried on a real Ubuntu 24.04.
- **ffmpeg source offer.** The bundled ffmpeg is a GPL build (BtbN on Windows and Linux, a pinned static build on macOS). The third-party notices name each build and the FFmpeg commit and where their sources are.
- **AUR account.** AUR registration was closed when the beta went out (2026-12-12). The PKGBUILD (`packaging/aur`) and the build's `aur` job are ready and skip themselves until an account exists and the `AUR_SSH_KEY` secret is set; until then the README sends Arch users to the AppImage.
- **Versions in 0.x.** Kazuto/actions computes the next version from commit types, so a breaking (`!`) commit would jump to 1.0.0. Avoid `!` until 1.0.
- **Export frame throughput.** Resolved by design (export window pipes straight to ffmpeg). The bench (`LYRA_BENCH=1`, a 3.5 minute song wiping all the time) holds 1080p30 to at least 2× real time. On a Ryzen 7 5800X: 1080p 2.4×, 1440p 1.6×, 4K 0.6× real time; a picture background costs about as much as a color. At 4K the drawing and readback alone reach 43 fps, and ffmpeg alone (the RGB overlay and x264 `medium`) about 39 fps; together they share the CPU. A faster x264 preset gained only 10–20 % there, so all resolutions keep `medium`. On a 60 s song, H.264 exported at 2.5× real time at 1080p and 0.60× at 4K, H.265 at 2.0–2.4× and 0.55–0.60×, AV1 at 1.9× and 0.52× (two runs each). Over a busy 1080p video background at 4K, H.265 was clearly the slowest (0.39×, H.264 0.65×).
- **CPU-only machines and memory.** The int8 large models need about 2 GB and 18 s per song on the CPU, the base model about 1.2 GB and 11 s. The worker releases the model when idle. Shorter windows saved little memory and didn't change accuracy.
- **WebGPU** in onnxruntime-node is experimental and untested on Windows and macOS. A worker crash falls back to the CPU and is remembered.
- **Hyphenation is not sung syllabification.** TeX patterns avoid splits a singer would make (e.g. single-letter syllables). The wizard's split review step must make corrections fast.
- **Undocumented YouTube Movie Maker files.** The formats were learned from KaddaOKTools and real files, not a specification. Exported `.rzlrc` files use the layer settings KaddaOKTools writes, which YTMM accepts, but haven't been opened in YTMM by us yet.
- **Installed fonts** make a project depend on the computer: on one without the font it is drawn in Noto Sans, with a warning. Bundling the font into the project folder would fix that, where the font's license allows.
- **Long video backgrounds** take a while to convert into their preview copy the first time (it is cached afterwards).
- **Generated backgrounds without a GPU.** With software WebGL (SwiftShader), a 1080p30 export draws 25–55 frames a second depending on the pattern, about real time; with a GPU the shaders cost little and reading the frames back dominates.
- **Minimum hardware** (stated in the README): 64-bit Windows 10 or later, macOS 14 or later on Apple Silicon, or a recent Linux; 8 GB RAM, 4 cores, about 2 GB of disk for models and caches; no GPU needed. 4K exports run slower than real time on most machines.

## 7. Tooling notes

- **TypeScript is pinned to 6.0.x.** TypeScript 7 lacks the classic compiler API that vue-tsc and typescript-eslint need. Don't use `baseUrl` (deprecated in 6.0).
- **pnpm** uses the `allowBuilds` map in `pnpm-workspace.yaml` to approve install scripts.
- **`apps/desktop`'s only runtime dependency is onnxruntime-node** (M2), kept external because it loads a native binding. Everything else is bundled, so electron-builder deals with pnpm's node_modules layout for that one package.
- **ffmpeg** comes from pinned, checksummed static GPL builds placed in `extraResources`: BtbN for Windows and Linux, and for macOS arm64 Martin Riedl's static build, which has libx264, libx265 and libsvtav1. The pins are in `scripts/ffmpeg-builds.mjs`; `scripts/fetch-ffmpeg.mjs` checks the encoders are there. These static builds are most of the installers' size (ffmpeg and ffprobe are about 180 MB each on Linux). Not `ffmpeg-static`, which is stuck on ffmpeg 6.1.
- **onnxruntime-node** (M2): skip its install-time CUDA download unless needed, `asarUnpack` its `bin/` folder, and prune other platforms' binaries from the package. 1.31.1 has no darwin-x64 binary, and its darwin-arm64 one is built for macOS 14.0, which sets the app's minimum.
- **Electron fuses** (M6): runAsNode, NODE_OPTIONS and loading the app from outside the asar are turned off; the Node inspector flags stay on for the packaged smoke test.
- **Version** comes from the release tag (`-c.extraMetadata.version`), not from `apps/desktop/package.json`. Started by hand on a branch, `build.yml` is a dry run: the version gets `-dev.<run>` and the installers stay workflow artifacts.
- **Screenshots** in the README and `docs/guide.md` come from `e2e/screenshots/`, a Playwright script outside the suite (`pnpm --filter @lyra/desktop screenshots`): a demo project from an excerpt of the alignment benchmark's CC BY song, timed by its annotations. Never songs from a user's library.
