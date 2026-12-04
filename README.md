# Lyra Studio

Lyra Studio is a karaoke video editor for Windows, macOS and Linux. Load a song,
paste its lyrics, time every syllable by tapping along, and export a karaoke video
with the classic color wipe.

It is inspired by Karafun Studio and KaddaOKTools. KaddaOKTools times the lyrics and
leaves the rendering to Windows-only programs; Lyra Studio renders the video itself,
so it runs on every platform.

Lyra Studio is in early development. Next up are vocal separation and an automatic
first draft of the timing, then themes and backgrounds, `.kbp` import and export, and
installers. [docs/design.md](docs/design.md) describes the plan and the architecture.

## Features

- **Projects:** a song is a folder (`My Song.lyra`) with its media and a versioned
  `project.json`. Changes are saved as you go, with undo and redo.
- **Lyrics:** paste the lyrics and Lyra Studio splits the words into syllables
  (English and German). Click between letters to split or join; write `beau/ti/ful`
  to force a split. Editing the lyrics later keeps the timing of unchanged words.
- **Tap timing:** play the song at 100, 75, 50 or 25 % speed without changing its
  pitch and press → as each syllable starts and ↓ where one ends before a pause.
  Tapping starts at the selected syllable with a 2 s lead-in; click a syllable
  while tapping to start over there. Tap calibration measures how late your taps
  land and corrects for it.
- **Timeline:** the waveform with every timed syllable. Drag an edge, or a whole
  syllable to slide it between its neighbours (Alt keeps the neighbours in place,
  Shift turns off snapping). Shift+click selects a range; Delete clears its timing.
- **Preview:** the video as it will look, while you edit and while you tap.
- **Export:** MP4 (H.264 and AAC) at 720p or 1080p and 25, 30 or 60 fps, drawn by
  the same code as the preview.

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

### Branches and releases

Work happens on feature branches, merged into `develop` through pull requests with
[conventional commit](https://www.conventionalcommits.org/) titles such as
`feat(Timeline): Snap to beats`. Every push to `develop` keeps a release pull request
into `main` up to date, titled with the next version (from `feat`, `fix` and breaking
changes) and listing the changes. Merging it, with a merge commit, tags and publishes
the release.

## License

GPL-3.0-or-later. The app bundles ffmpeg (GPL build), Rubber Band (GPL) and
Noto Sans (SIL Open Font License).
