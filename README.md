# Lyra Studio

Lyra Studio is a karaoke video editor for Windows, macOS and Linux. Load a song,
paste its lyrics, time every syllable by tapping along, and export a karaoke video
with the classic color wipe.

It is inspired by Karafun Studio and KaddaOKTools. KaddaOKTools times the lyrics and
leaves the rendering to Windows-only programs; Lyra Studio renders the video itself,
so it runs on every platform.

Lyra Studio is in early development. Next up are installers.
[docs/design.md](docs/design.md) describes the plan and the architecture.

## Features

- **Projects:** a song is a folder (`My Song.lyra`) with its media and a versioned
  `project.json`. Changes are saved as you go, with undo and redo.
- **Lyrics:** paste the lyrics and Lyra Studio splits the words into syllables
  (English and German). Click between letters to split or join; write `beau/ti/ful`
  to force a split. A line `[Mira]` names the singer of the lines below it, and a line
  in parentheses, `(ooh ooh)`, is backing vocals. Editing the lyrics later keeps the
  timing of unchanged words.
- **Automatic timing:** add the vocal and instrumental stems you made (for example
  with Ultimate Vocal Remover), and a speech recognition model times every syllable
  for a first draft, on your computer. The model downloads on first use (English or
  German). Syllables it is unsure of are flagged so you can check them, and selected
  lines can be timed again at any point.
- **Tap timing:** play the song at 100, 75, 50 or 25 % speed without changing its
  pitch and press → as each syllable starts and ↓ where one ends before a pause.
  Tapping starts at the selected syllable with a 2 s lead-in; click a syllable
  while tapping to start over there. Tap calibration measures how late your taps
  land and corrects for it. The playback volume and mute are remembered on your
  computer and don't change the exported video.
- **Timeline:** the waveform with every timed syllable. Drag an edge, or a whole
  syllable to slide it between its neighbours (Alt keeps the neighbours in place,
  Shift turns off snapping). Shift+click selects a range; Delete clears its timing.
  Backing vocals have a lane of their own, and the Screen lane shows when each page
  is on screen: drag its ends to show or clear a page earlier or later.
- **Singers and backing vocals:** each singer gets colors of their own, and their
  name can show above their lines. Backing vocals are timed on their own, as they are
  sung over the lead, and show at the top or just above the lead lines, smaller and
  in italics.
- **Pages:** 1 to 4 lines on screen, swapped a page at a time or rolling line by
  line. Pages break on their own after long gaps; start a new page at any line.
- **Style:** presets (Classic, Lantern, Neon and Paper) and presets of your own;
  bundled fonts or the ones installed on your computer; colors, outline and spacing;
  a wipe by syllable, word or line, with an optional soft edge; a title card and
  countdown dots before the singing starts.
- **Backgrounds:** a color, a picture, a looping video, or a generated pattern (flow,
  aurora, bokeh, waves or stars) that lights up as lines and syllables are sung, so
  the video shows the singing even without vocals. Dim it as much as you like so the
  lyrics stay readable.
- **KaddaOKTools and YouTube Movie Maker:** import a YouTube Movie Maker project
  (`.rzmmpj`) with its song, stems, background, colors and timed lyrics, even when
  its files have moved since; or bring just the timed lyrics (`.rzlrc`) into a new
  project. Export the timing as `.rzlrc` to take a song back.
- **Preview:** the video as it will look, while you edit and while you tap.
- **Export:** MP4 at 720p, 1080p, 1440p or 4K and 25, 30 or 60 fps, drawn by the
  same code as the preview. H.264 plays everywhere; over a video background H.265 makes
  files about 40 % smaller for most TVs and Apple devices, and AV1 about a quarter
  smaller for newer devices. Three quality presets (Small, Standard, High), each with a
  size limit you see before exporting.
- **Render queue:** exports render one after another in the background while you
  keep working, even with their projects closed. Queue a whole folder of projects at
  once, pause, cancel, retry or reorder; the queue comes back after a restart,
  paused until you start it.

## Development

You need Node 24 and pnpm 12 (`corepack enable`).

```bash
pnpm install
node scripts/fetch-ffmpeg.mjs   # pinned, checksummed ffmpeg (Linux and Windows x64)
pnpm dev                        # the app with hot reload
```

`pnpm build && pnpm --filter @lyra/desktop start` runs the production build.

| Path                    | What it is                                                           |
| ----------------------- | -------------------------------------------------------------------- |
| `apps/desktop`          | The Electron app (Vue 3 and Pinia)                                   |
| `packages/core`         | Project model, undo, timing, tapping, paging, syllables; no UI       |
| `packages/render`       | Layout and drawing of the video frames, shared by preview and export |
| `packages/ml`           | Alignment of the lyrics to the vocals with a speech model            |
| `packages/rubberband`   | Rubber Band built to WebAssembly, for slowed playback                |
| `spikes/ml-feasibility` | The stem separation and alignment spike, its own workspace           |
| `docs/design.md`        | Scope, architecture and decisions                                    |

### Checks

| Command          | What it does                                             |
| ---------------- | -------------------------------------------------------- |
| `pnpm lint`      | ESLint, including the rules that keep the packages apart |
| `pnpm typecheck` | TypeScript and vue-tsc in every package                  |
| `pnpm test`      | Vitest unit tests                                        |
| `pnpm test:e2e`  | Playwright against the built app (`pnpm build` first)    |

The e2e tests include golden frames of the video, one baseline per platform. After
an intended visual change, update them with
`pnpm --filter @lyra/desktop test:e2e golden --update-snapshots`.
`LYRA_BENCH=1 pnpm test:e2e export-bench` measures export speed.

`packages/rubberband/rubberband.wasm` is committed. `pnpm --filter @lyra/rubberband build:wasm`
rebuilds it from upstream Rubber Band in a pinned Emscripten Docker image, and `check:wasm`
confirms the committed file matches that build byte for byte.

### Branches and releases

Work happens on feature branches, merged into `develop` through pull requests with
[conventional commit](https://www.conventionalcommits.org/) titles such as
`feat(Timeline): Snap to beats`. Every push to `develop` keeps a release pull request
into `main` up to date, titled with the next version (from `feat`, `fix` and breaking
changes) and listing the changes. Merging it, with a merge commit, tags and publishes
the release.

## License

GPL-3.0-or-later. The app bundles ffmpeg (GPL build), Rubber Band (GPL-2.0-or-later,
built from upstream) and the fonts Noto Sans, Inter, Montserrat, Nunito, Oswald,
Playfair Display and, for the editor, Geist (SIL Open Font License).
