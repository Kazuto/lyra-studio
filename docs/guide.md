# Lyra Studio guide

This guide takes one song from the audio file to the finished karaoke video. To install Lyra Studio, see
the [README](../README.md#installing).

1. [Before you start](#before-you-start)
2. [A new project](#a-new-project)
3. [Lyrics](#lyrics)
4. [Automatic timing](#automatic-timing)
5. [Tap timing](#tap-timing)
6. [Fixing the timing](#fixing-the-timing)
7. [Style](#style)
8. [Export and the render queue](#export-and-the-render-queue)
9. [KaddaOKTools and YouTube Movie Maker](#kaddaoktools-and-youtube-movie-maker)
10. [Where things are](#where-things-are)

## Before you start

You need the song as an audio file (MP3, FLAC, WAV, OGG, Opus, M4A, AAC or WMA; a music video works too)
and its lyrics as text.

Stems help, but you don't need them:

- A **vocal stem**, the singing on its own, makes automatic timing much more accurate, and lets you turn
  the singer up while you time.
- An **instrumental stem**, the music without the singing, is what a karaoke video usually plays.

Lyra Studio doesn't make stems itself. [Ultimate Vocal Remover](https://github.com/Anjok07/ultimatevocalremovergui)
is free and does it well: run the song through one of its vocal models and save both outputs as WAV or
FLAC.

## A new project

Click **New project…** on the start screen (or Ctrl+N, ⌘N on a Mac). A wizard takes you through four
steps:

1. **Song:** choose the song, add the stems if you have them, and check the title, artist and language.
   The language decides how words split into syllables and which model times them.
2. **Lyrics:** paste the lyrics (see [Lyrics](#lyrics)).
3. **Syllables:** check how the words split.
4. **Sync:** an automatic draft, or tap it yourself.

Each project is a folder, `Artist - Title.lyra`, in `Documents/Lyra Studio` unless you choose another
place in the first step. It holds a copy of the song and stems and the project itself; changes are saved
as you go. Undo and redo (Ctrl+Z and Ctrl+Shift+Z, ⌘ on a Mac) work across everything you do in a project.

## Lyrics

![The lyrics step, with the syntax next to the lyrics](images/wizard-lyrics.png)

Paste the lyrics one sung line per text line. A few markers shape them:

| You write     | It means                                                                    |
| ------------- | --------------------------------------------------------------------------- |
| `beau/ti/ful` | Split the word into syllables exactly there                                 |
| a blank line  | The next line starts a new page                                             |
| `[Mira]`      | The lines below are sung by Mira, until the next name                       |
| `(ooh ooh)`   | The whole line is backing vocals, timed and shown apart from the lead lines |

Headers that lyric sites add, such as `[Chorus]` or `[Verse 2]`, are skipped. `[Verse 2: Mira]` gives the
lines below to Mira. For two singers at once, name them together, `[Mira & Theo]`: that's a singer of its
own, with its own colors.

![The syllables step: click between letters to split, click a split to join](images/wizard-syllables.png)

Words without a `/` are split for you (English and German). In the Syllables step, click between two
letters to split a syllable, or click a split to join it again. Each syllable is one step of the wipe.

You can change the lyrics later with **Edit lyrics…** in the editor. Words you didn't change keep their
timing.

## Automatic timing

![The Sync step: an automatic draft, the model and what it listens to](images/wizard-timing.png)

Automatic timing listens to the singing and places every syllable, on your computer. It is a first draft:
expect to fix some of it, most often the first lines after a long intro and the ends of lines.

1. Choose **Automatic draft** in the Sync step.
2. **Listen to:** the vocal stem if you added one. With the whole song, the music makes the draft much
   less accurate.
3. **Model:** English or German, matching the song's language. The first time, click **Download model**
   (about 340 MB for English); it stays on your computer for later songs.
4. Click **Time automatically**, then **Open in editor**.

Syllables it is unsure of are **flagged for review**: an amber mark in the lyrics list, and **Next
flagged** in the panel on the right jumps to the next one.

In the editor you can time selected lines again at any point: select them and click **Auto-time
lines…**, or right-click them and choose **Auto-time line**, which starts right away with the vocal stem
and the model you used last. Only the selected lines change.

## Tap timing

Tap timing is the classic way: play the song and press a key as each syllable starts.

1. Click the syllable to start from in the lyrics list, or the first line.
2. Press **Enter**. The song starts 2 seconds before that syllable.
3. Press **→** as each syllable starts, and **↓** where a syllable ends before a pause. Without ↓, a
   syllable lasts until the next one starts.
4. Press **Escape** or **Space** to stop. To start over at a syllable, click it while tapping.

Slow the song down for fast passages: **0.25×, 0.5× or 0.75×** under the preview keep its pitch.

With stems, the **vocal balance** (the microphone next to the volume) changes what you hear. Slide it
toward **Vocals** to turn the music down and hear the singer clearly, or toward **Instrumental** to take
the singing out and hear what the video will sound like. The middle is the song as it is; double-click the
slider to go back there. It goes as far as the stems you added and is remembered on your computer.

**Tap calibration** (the stopwatch next to the speeds) measures how late your taps land: you hear clicks
and tap along, and every tap is then shifted by that amount. Use the headphones or speakers you time
with.

## Fixing the timing

![The editor: lyrics list, preview, and timeline with the singer and screen lanes](images/editor.png)

The **timeline** shows the waveform and every timed syllable. Ctrl+wheel zooms in and out.

- **Drag an edge** of a syllable to change where it starts or ends.
- **Drag a whole syllable** to slide it between its neighbours. Hold **Alt** to move it without pushing
  its neighbours, and **Shift** to turn off snapping.
- **Click** selects a syllable, **double-click** its word, **triple-click** its line, and **Shift+click**
  a range. **Delete** clears the timing of what is selected.
- **Space** plays and pauses from the playhead.
- **Right-click** a syllable, in the lyrics list or on the timeline, for a menu of what you can do with
  it, or with the selection it is part of.

To get a syllable exactly right, select it and press **F** (or click **Fine-tune timing…**). The
**Syllable timing** window shows its line and plays it over and over, slowed down, from a second before
to a second after. It plays the vocal stem if you added one, so you hear the voice alone.

- Drag the **Start** and **End** handles, or use **←/→** for the start and **Shift+←/→** for the end
  (10 ms a press). The ± buttons move 10 ms, or 1 ms with Shift. You can also type a time.
- A syllable touching its neighbour moves it along; hold **Alt** to move only this one.
- **↑/↓** go to the previous or next syllable. **Apply** keeps the changes as one undo step; **Cancel**
  takes them all back.
- Pre-roll, post-roll, loop speed and what you listen to are remembered.

With several singers, each has a **lane**: drag syllables into another singer's lane to give them to that
singer, for example a word sung by both. **Backing vocals** have their own lane and are timed on their
own, as they are sung over the lead.

The **Screen** lane shows when each page is on screen. Drag the ends of a page to show it earlier or
clear it later. To start a new page at a line, select it and click **New page from this line**. With
singers apart, each singer's box has its own row.

## Style

![The Style tab: text, singers, wipe and layout on the left; the background on the right](images/style.png)

The **Style** tab (or the **2** key) changes how the video looks. The preview shows every change at once.

- **Presets:** Classic, Lantern, Neon and Paper. **Save preset…** keeps the text, colors, wipe, layout and
  background color for other songs.
- **Text:** the bundled fonts or any font installed on your computer, its weight, size and outline.
- **Singers:** the colors of each singer's sung and unsung text. **Add singer** for duets; **Singer names
  above lines** shows who sings.
- **Wipe:** by syllable, word or line, with an optional soft edge.
- **Layout:** 1 to 4 lines on screen, **Rolling** (a line at a time) or **By page**, at the top, center or
  bottom, lined up **Left**, **Center** or **Right**. With several singers, **Singers: Apart** gives each
  singer a box of their own, one under the other in the order of their lanes. Each box shows its singer's
  next lines while another singer is still singing, which suits duets where the singers take turns.
- **Singer boxes:** with **Apart**, each singer has a row under Layout. Its button opens their box: a font,
  size and alignment of their own (backing lines keep the style's). Drag a box in the preview to put it
  anywhere: it snaps to the middle and the margins and to the other boxes, and **Shift** moves it freely.
  Or click it and use the arrow keys (**Shift** for single pixels). A double-click puts it back with the
  others. A box that covers another singer's lines turns red: its badge lists when, with **Go there**.
- **Background:** a color, a picture, a looping video, or a **Generated** pattern that lights up in the
  singers' colors as lines are sung. **Dim** darkens it so the lyrics stay readable.
- **Between lines:** a **title card** before the singing starts and **countdown dots** before the first
  line and after long gaps.
- **Backing vocals:** at the top of the screen or just above the lead lines, with their own colors.

## Export and the render queue

![The Render tab: export options, and the render queue on the right](images/render.png)

Click **Export MP4** (or the **Render** tab, key **3**):

- **Resolution:** 720p, 1080p, 1440p or 4K, and 25, 30 or 60 frames per second.
- **Quality:** Small, Standard or High. Below the options you see the most the file can take up.
- **Codec:** **H.264** plays everywhere. Over a video background, **H.265** makes files about 40 % smaller
  for most TVs and Apple devices, and **AV1** about a quarter smaller for newer devices.
- **Audio:** the **instrumental** stem, or the **full song**.

**Export…** asks where to save the video and puts it in the **render queue**. Exports render one after
another in the background, so you can keep working or open the next song, even with the project closed.
The queue (the menu's **Render queue…**) can pause, cancel, retry and reorder. Its **Add projects…** queues
several projects at once with the same video settings, each video named after its project. If you quit while it's rendering, Lyra Studio asks whether to keep rendering;
after a restart the queue comes back paused.

A video renders from the project as last saved, so edits you make while it waits in the queue end up in
it, and edits after it started don't.

## KaddaOKTools and YouTube Movie Maker

- **Import YTMM project…** on the start screen opens a YouTube Movie Maker project (`.rzmmpj`) with its
  song, stems, background, colors and timed lyrics. A project remembers its files by where they were when
  it was saved, often on another computer, so Lyra Studio looks for them near the project file.
- **Import .rzlrc…** in the Lyrics step brings in just the timed lyrics from KaddaOKTools or YouTube Movie
  Maker.
- **Export lyrics as .rzlrc…** in the Render tab saves the timing for YouTube Movie Maker.

## Where things are

| What               | Windows                        | macOS                                              | Linux                          |
| ------------------ | ------------------------------ | -------------------------------------------------- | ------------------------------ |
| Projects (default) | `Documents\Lyra Studio`        | `~/Documents/Lyra Studio`                          | `~/Documents/Lyra Studio`      |
| Timing models      | `%APPDATA%\Lyra Studio\models` | `~/Library/Application Support/Lyra Studio/models` | `~/.config/Lyra Studio/models` |
| Log (`main.log`)   | `%APPDATA%\Lyra Studio\logs`   | `~/Library/Logs/Lyra Studio`                       | `~/.config/Lyra Studio/logs`   |

The menu's **Open log folder** opens the log folder for you. When something goes wrong, **Report a
problem…** in the same menu opens a GitHub issue with the version, your system and the end of the log
filled in.
