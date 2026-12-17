# Lyra Studio

Lyra Studio is a karaoke video editor for Windows, macOS and Linux. Load a song,
paste its lyrics, time every syllable by tapping along or from an automatic draft,
and export a karaoke video with the classic color wipe.
[See it in action on its website.](https://lyra-studio.kazuto.de/)

![A line being sung: the color wipes across it syllable by syllable](docs/images/wipe.gif)

It is inspired by Karafun Studio and KaddaOKTools. KaddaOKTools times the lyrics and
leaves the rendering to Windows-only programs; Lyra Studio renders the video itself,
so it runs on every platform.

![The editor: the lyrics on the left, the preview, and the timeline below](docs/images/editor.png)

> [!NOTE]
> Lyra Studio is in beta. It works, but expect rough edges, and please
> [report what you run into](#reporting-problems).

## Download

Get the file for your system from the
[latest release](https://github.com/Kazuto/lyra-studio/releases/latest):

| System                             | File                                                                                        |
| ---------------------------------- | ------------------------------------------------------------------------------------------- |
| Windows 10 or 11, 64-bit           | `Lyra-Studio-…-win-x64-setup.exe`, or `Lyra-Studio-…-win-x64.zip` to run without installing |
| macOS 14 or later on Apple Silicon | `Lyra-Studio-…-mac-arm64.dmg`                                                               |
| Linux, 64-bit                      | `Lyra-Studio-…-linux-x86_64.AppImage` or `Lyra-Studio-…-linux-amd64.deb`                    |

Lyra Studio tells you when a new version is out; install it the same way, over the old one.

## Installing

The installers aren't signed yet, so Windows and macOS ask you once before the first start.

**Windows:** run the setup. When SmartScreen says "Windows protected your PC", click
**More info**, then **Run anyway**. Lyra Studio installs for your user account, without
administrator rights. The `.zip` needs no installing: extract it and start `Lyra Studio.exe`.

**macOS:** open the `.dmg` and drag Lyra Studio into Applications. The first time you open
it, macOS says it can't verify the app. Close that message, open **System Settings →
Privacy & Security**, scroll down to "Lyra Studio was blocked", click **Open Anyway** and
confirm. Or, in Terminal: `xattr -dr com.apple.quarantine "/Applications/Lyra Studio.app"`.

**Linux:**

- **.deb** (Debian, Ubuntu, Mint): `sudo apt install ./Lyra-Studio-…-linux-amd64.deb`.
  It sets up Chromium's sandbox, with an AppArmor profile on Ubuntu 24.04 and later.
- **AppImage:** make it executable (`chmod +x Lyra-Studio-…-linux-x86_64.AppImage`) and
  start it. If it complains about FUSE, install `libfuse2` (`libfuse2t64` on Ubuntu 24.04).
  Ubuntu 24.04 and later block the sandbox for AppImages: use the `.deb` there.
- **Arch Linux:** the AppImage, for now. An AUR package, `lyra-studio-bin`, will follow.

## System requirements

- 64-bit Windows 10 or later, macOS 14 or later on Apple Silicon, or a recent 64-bit Linux.
- 8 GB of memory and 4 CPU cores.
- About 2 GB of disk space for the timing models and caches, besides your projects.
- No graphics card needed: automatic timing uses the GPU when it can and the CPU
  otherwise. 4K exports render slower than real time on most computers.

## Getting started

[The guide](docs/guide.md) takes a song from start to finish: stems and lyrics, the new
project wizard, automatic and tap timing, fixing the timing, style, and the export.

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
  Each singer has a lane: drag syllables into another singer's lane to give them to
  them. Backing vocals have a lane of their own, and the Screen lane shows when each
  page is on screen: drag its ends to show or clear a page earlier or later.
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

## Privacy

Lyra Studio goes online for two things only:

- **The update check:** on start, at most once a day, it asks GitHub for the latest
  release. Turn it off in the menu: **Check for updates on start**.
- **Timing models:** automatic timing downloads its model from Hugging Face when you click
  **Download model**. Tap timing needs no model.

Nothing else leaves your computer: no account, no analytics.

## Reporting problems

Menu → **Report a problem…** gathers the version, your system and the end of the log, and
opens a GitHub issue with them filled in, for you to look over and send. Issues are public,
so check the log for anything you'd rather not share; you need a GitHub account to send it. Ideas are welcome as
[feature requests](https://github.com/Kazuto/lyra-studio/issues/new?template=feature.yml).

## Development

[docs/design.md](docs/design.md) describes the architecture and the decisions behind it.

You need Node 24 and pnpm 12 (`corepack enable`).

```bash
pnpm install
node scripts/fetch-ffmpeg.mjs   # pinned, checksummed ffmpeg for your platform
pnpm dev                        # the app with hot reload
```

`pnpm build && pnpm --filter @lyra/desktop start` runs the production build.

On Ubuntu 24.04 and later, Electron from `node_modules` aborts with "The SUID sandbox helper binary was
found, but is not configured correctly": Ubuntu restricts the user namespaces Chromium's sandbox needs. An
AppArmor profile lets it use them, for any checkout and Electron version:

```bash
sudo install -m 644 scripts/apparmor/lyra-studio-dev /etc/apparmor.d/
sudo apparmor_parser -r /etc/apparmor.d/lyra-studio-dev
```

| Path                    | What it is                                                           |
| ----------------------- | -------------------------------------------------------------------- |
| `apps/desktop`          | The Electron app (Vue 3 and Pinia)                                   |
| `apps/site`             | The website, on GitHub Pages                                         |
| `packages/core`         | Project model, undo, timing, tapping, paging, syllables; no UI       |
| `packages/render`       | Layout and drawing of the video frames, shared by preview and export |
| `packages/ml`           | Alignment of the lyrics to the vocals with a speech model            |
| `packages/rubberband`   | Rubber Band built to WebAssembly, for slowed playback                |
| `spikes/ml-feasibility` | The stem separation and alignment spike, its own workspace           |
| `packaging/aur`         | The `lyra-studio-bin` package for Arch Linux, not on the AUR yet     |
| `docs/guide.md`         | How to use Lyra Studio; its pictures are in `docs/images`            |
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

### Packaging

`pnpm package` builds the installers for the system you're on into `apps/desktop/dist/`
(`pnpm package:dir` only the unpacked app, which is quicker).
`LYRA_APP_EXECUTABLE=<the unpacked app's executable> pnpm --filter @lyra/desktop test:e2e smoke`
runs the smoke test against it.

The pictures in this README and the guide, and the website's demo video, come from
`pnpm --filter @lyra/desktop screenshots` (after `pnpm build`), which makes a demo project
from a CC BY song (see [License](#license)).
It opens windows; on Linux, `xvfb-run -a -s "-screen 0 1920x1080x24"` in front of it keeps
them off your screen.

### Website

`apps/site` is one static page: `pnpm --filter @lyra/site dev` serves it, `build` writes it to
`apps/site/dist/`. Its download button picks the visitor's system and asks GitHub's API for the
latest release's files. The Pages workflow publishes it at https://lyra-studio.kazuto.de whenever
`main` changes the site, its pictures or the icon.

### Branches and releases

Work happens on feature branches, merged into `develop` through pull requests with
[conventional commit](https://www.conventionalcommits.org/) titles such as
`feat(Timeline): Snap to beats`. Every push to `develop` keeps a release pull request
into `main` up to date, titled with the next version (from `feat`, `fix` and breaking
changes) and listing the changes. Merging it, with a merge commit, tags and publishes
the release: CI then builds the installers on Windows, macOS and Linux, smoke-tests
each one, and attaches them to the release with their checksums. Once the AUR package
exists and the `AUR_SSH_KEY` secret is set, it updates that too.

## License

GPL-3.0-or-later. The app bundles ffmpeg (GPL build), Rubber Band (GPL-2.0-or-later,
built from upstream) and the fonts Noto Sans, Inter, Montserrat, Nunito, Oswald,
Playfair Display and, for the editor, Geist (SIL Open Font License). Each install
has the full list of third-party software and its licenses in
`resources/THIRD_PARTY_NOTICES.txt` (inside the app bundle on macOS).

The screenshots, the animation and the website's video show an excerpt (0:18 to 0:51) of
[Feel (Stripped)](https://www.jamendo.com/track/1481500/feel-stripped) by Cortez,
licensed CC BY, with its lyrics and word timing from the
[JamendoLyrics](https://huggingface.co/datasets/jamendolyrics/jamendolyrics) dataset;
the lyrics are capitalized.
