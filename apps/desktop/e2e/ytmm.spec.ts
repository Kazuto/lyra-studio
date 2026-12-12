import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ffmpegBin, launch, makeTone, newProject, stubDialogs, tempDir } from './app';

// A made-up song in the layout KaddaOKTools leaves behind: the audio in one folder tree, the YouTube
// Movie Maker project and its lyrics in another, the project naming them by Windows paths.
const LYRICS = `<?xml version="1.0" encoding="UTF-16"?>
<Lyric dAudioDuration="6" LayerName="Lyrics" clrOverlayFont="255" clrOverlayEdge="0" BKColor="0">
\t<fontoptions clrFont="16777215" clrOutline="0"><fontname>Arial</fontname></fontoptions>
\t<mediafile>H:\\Karaoke\\Audio\\Mira\\Night Song\\song.mp3</mediafile>
\t<item dStartTime="1" dEndTime="2"><text>Hel&lt;1.5&gt;lo </text></item>
\t<item dStartTime="4" dEndTime="5"><text>third &lt;4.5+0.2&gt;line </text></item>
</Lyric>
<Lyric dAudioDuration="6" LayerName="Lyrics 2">
\t<item dStartTime="2.5" dEndTime="3.5"><text>sec&lt;3&gt;ond </text></item>
</Lyric>
<Lyric dAudioDuration="6" LayerName="Top">
\t<item dStartTime="2.6" dEndTime="3.4"><text>(ooh) </text></item>
</Lyric>
`;

const utf16 = (text: string) => Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);

/** The library: returns the project file and the lyrics file. */
async function library(): Promise<{ project: string; lyrics: string }> {
  const root = await tempDir();
  const audio = join(root, 'Audio/Mira/Night Song');
  const projects = join(root, 'Projects/Mira/Night Song');
  const win = 'H:\\Karaoke\\Audio\\Mira\\Night Song\\';

  await mkdir(audio, { recursive: true });
  await mkdir(projects, { recursive: true });
  makeTone(join(audio, 'song.mp3'), 6, { title: 'Night Song', artist: 'Mira' });
  makeTone(join(audio, 'instrumental.mp3'), 6);
  execFileSync(ffmpegBin('ffmpeg'), ['-nostdin', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=red:s=64x36', '-frames:v', '1', join(audio, 'background.png')]);
  await writeFile(join(projects, 'Night Song.rzlrc'), utf16(LYRICS));

  // Saved as plain UTF-8 while declaring UTF-16, as some projects are.
  const project = `<?xml version="1.0" encoding="UTF-16"?>
<project fps="30">
  <line eLine="2" szLineName="Original Audio"><item dEditorStartTime="0.1"><source>${win}song.mp3</source></item></line>
  <line eLine="4" szLineName="Karaoke"><item><source>H:\\Karaoke\\Projects\\Mira\\Night Song\\Night Song.rzlrc</source></item></line>
  <line eLine="15" szLineName="Background"><item><source>${win}background.png</source></item></line>
  <line eLine="46" szLineName="No-Vocals Audio"><item><source>${win}instrumental.mp3</source></item></line>
  <line eLine="47" szLineName="Vocals-Only"><item><source>${win}vocals.flac</source></item></line>
</project>
`;

  await writeFile(join(projects, 'Night Song.rzmmpj'), project);

  return { project: join(projects, 'Night Song.rzmmpj'), lyrics: join(projects, 'Night Song.rzlrc') };
}

interface SavedProject {
  meta: { title: string; artist: string; language: string };
  audio: Record<string, { path: string } | null>;
  lines: { backing?: true; words: { syllables: { text: string; start: number | null; end: number | null }[] }[] }[];
  style: { colors: { sungFill: string } };
  background: { kind: string; media?: { path: string } };
}

const syllables = (p: SavedProject) =>
  p.lines.map((l) => [l.backing ? 'backing' : 'lead', l.words.map((w) => w.syllables.map((s) => `${s.text} ${s.start}-${s.end}`))]);

test('a YouTube Movie Maker project comes in with its song, stem, background and timed lyrics', async () => {
  const { project } = await library();
  const { app, page, projects } = await launch();

  await stubDialogs(app, { open: project });
  await page.getByRole('button', { name: 'Import YTMM project…' }).click();

  const report = page.getByRole('dialog', { name: 'Imported from YouTube Movie Maker' });

  await expect(report.getByTestId('import-song')).toContainText('song.mp3');
  await expect(report.getByTestId('import-instrumental')).toContainText('instrumental.mp3');
  await expect(report.getByTestId('import-vocals')).toContainText('vocals.flac wasn’t found');
  await expect(report.getByTestId('import-background')).toContainText('background.png');
  await expect(report.getByTestId('import-lyrics')).toContainText('4 lines, 1 of them backing vocals, from 3 layers');
  await expect(report.getByLabel('Language')).toHaveText('English');
  await report.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();

  const folder = join(projects, 'Mira - Night Song.lyra');
  const saved = JSON.parse(await readFile(join(folder, 'project.json'), 'utf8')) as SavedProject;

  expect(saved.meta).toEqual({ title: 'Night Song', artist: 'Mira', language: 'en' });
  expect(saved.audio['original']!.path).toBe('media/song.mp3');
  expect(saved.audio['instrumental']!.path).toBe('stems/instrumental.mp3');
  expect(saved.audio['vocals']).toBeUndefined();
  expect(saved.background).toMatchObject({ kind: 'image', media: { path: 'media/background.png' } });
  expect(saved.style.colors.sungFill).toBe('#ff0000');
  expect(syllables(saved)).toEqual([
    ['lead', [['Hel 1000-1500', 'lo 1500-2000']]],
    ['lead', [['sec 2500-3000', 'ond 3000-3500']]],
    ['backing', [['ooh 2600-3400']]],
    ['lead', [['third 4000-4500'], ['line 4700-5000']]],
  ]);
  await app.close();
});

test('timed lyrics from an .rzlrc in the lyrics step, and back out as an .rzlrc', async () => {
  const { lyrics } = await library();
  const dir = await tempDir();
  const song = join(dir, 'tone.mp3');

  makeTone(song, 6);
  const launched = await launch();
  const { app, page } = launched;

  await newProject(launched, { dir, name: 'Night Song', song });
  await page.getByRole('button', { name: 'Continue' }).click();
  await stubDialogs(app, { open: lyrics });
  await page.getByRole('button', { name: 'Import .rzlrc…' }).click();
  await expect(page.getByTestId('rzlrc-imported')).toContainText('4 timed lines from Night Song.rzlrc, 1 of them backing vocals.');
  await expect(page.getByLabel('Lyrics')).toHaveValue('Hello\nsecond\n(ooh)\nthird line');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Open in editor' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();

  const out = join(dir, 'exported.rzlrc');

  await page.getByRole('button', { name: 'Export MP4' }).click();
  await stubDialogs(app, { save: out });
  await page.getByRole('button', { name: 'Export lyrics as .rzlrc…' }).click();
  await expect(page.getByTestId('rzlrc-saved')).toContainText('Saved exported.rzlrc.');

  const bytes = await readFile(out);
  const xml = bytes.subarray(2).toString('utf16le');

  expect([...bytes.subarray(0, 2)]).toEqual([0xff, 0xfe]);
  expect(xml).toContain('<item dStartTime="1" dEndTime="2"');
  expect(xml).toContain('<text>Hel&lt;1.5&gt;lo </text>');
  expect(xml).toContain('<text>third &lt;4.5+0.2&gt;line </text>');
  expect(xml).toContain('LayerName="Backing vocals"');
  expect(xml).toContain('<text>(ooh) </text>');
  await app.close();
});
