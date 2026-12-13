// The pictures in the README and the guide (docs/images/) and the landing page's video (apps/site/public/), from a
// demo project: "Yeah oh" and the first verse of Cortez – Feel (Stripped), CC BY, from JamendoLyrics, timed by
// its hand-annotated word onsets. Not part of the e2e suite: `pnpm --filter @lyra/desktop screenshots` after
// `pnpm build` (on xvfb, see the README).
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ffmpegBin, launch, newProject, retimeAndReopen, stubDialogs, tempDir } from '../app';

const ROOT = join(__dirname, '../../../..');
const IMAGES = join(ROOT, 'docs/images');
const SITE_MEDIA = join(ROOT, 'apps/site/public');
// Shared with packages/ml/bench, which downloads the same files.
const CACHE = join(ROOT, '.cache/bench/cortez-feel');
const DATASET =
  'https://huggingface.co/datasets/jamendolyrics/jamendolyrics/resolve/de188c963fd4539bc769b3feb83582e5a9595e36';
const SONG = {
  'audio.mp3': [
    `${DATASET}/subsets/en/mp3/Cortez_-_Feel__Stripped_.mp3`,
    'beefa48e4520bb290e739faa7c0a91e4e7296fb239577966b2129934ccf86b31',
  ],
  'words.csv': [
    `${DATASET}/annotations/words/Cortez_-_Feel__Stripped_.csv`,
    '5f8f43dd1443b0fe53962491e9a268f13ee3a1b277a9e92d4b962c3a2d9863e4',
  ],
  'lyrics.txt': [
    `${DATASET}/lyrics/Cortez_-_Feel__Stripped_.txt`,
    'e065dd05dcdafc080d0d17d8a312b13036fcc62577b3699a959f3d5baf16cf4a',
  ],
} as const;
/** The excerpt: from 18 s, 33 s long, its first 8 lines. */
const FROM_S = 18;
const SECONDS = 33;
const LINES = 8;
const SIZE = { width: 1440, height: 900 };

async function ensureSong(): Promise<void> {
  await mkdir(CACHE, { recursive: true });

  for (const [name, [url, sha256]] of Object.entries(SONG)) {
    const path = join(CACHE, name);

    if (!existsSync(path)) {
      const res = await fetch(url);

      if (!res.ok) throw new Error(`${url}: ${res.status}`);

      await writeFile(path, Buffer.from(await res.arrayBuffer()));
    }

    const actual = createHash('sha256')
      .update(await readFile(path))
      .digest('hex');

    if (actual !== sha256) throw new Error(`${path} has the wrong checksum`);
  }
}

/** The excerpt's lyrics with their stanza breaks, capitalized for the screen (the dataset has them in lower case). */
async function excerptLyrics(): Promise<string> {
  const out: string[] = [];
  let lines = 0;

  for (const line of (await readFile(join(CACHE, 'lyrics.txt'), 'utf8')).split('\n')) {
    if (lines === LINES) break;

    if (line.trim()) lines++;

    out.push(line.replace(/\bi\b/g, 'I').replace(/^\w/, (c) => c.toUpperCase()));
  }

  return out.join('\n').trim();
}

/** Each word's onset and end in the excerpt, in ms. */
async function wordTimes(): Promise<[number, number][]> {
  const rows = (await readFile(join(CACHE, 'words.csv'), 'utf8')).trim().split('\n').slice(1);

  return rows.map((row) => {
    const [start, end] = row.split(',').map(Number) as [number, number];

    return [Math.round((start - FROM_S) * 1000), Math.round((end - FROM_S) * 1000)];
  });
}

/** Syllable times per line: each word's span shared evenly among its syllables. */
async function syllableTimes(folder: string): Promise<[number, number][][]> {
  const doc = JSON.parse(await readFile(join(folder, 'project.json'), 'utf8')) as {
    lines: { words: { syllables: unknown[] }[] }[];
  };
  const words = await wordTimes();
  let w = 0;

  return doc.lines.map((line) =>
    line.words.flatMap((word) => {
      const [start, end] = words[w++]!;
      const n = word.syllables.length;

      return word.syllables.map(
        (_, k) =>
          [
            start + Math.round(((end - start) * k) / n),
            start + Math.round(((end - start) * (k + 1)) / n),
          ] as [number, number],
      );
    }),
  );
}

const shot = (page: Page, name: string) => page.screenshot({ path: join(IMAGES, `${name}.png`) });

const positionMs = async (page: Page) => {
  const m = /(\d+):(\d+)\.(\d+)/.exec((await page.getByTestId('position').textContent()) ?? '');

  return m ? Number(m[1]) * 60_000 + Number(m[2]) * 1000 + Number(m[3]) : 0;
};

test('screenshots', async () => {
  test.setTimeout(300_000);
  await ensureSong();
  await mkdir(IMAGES, { recursive: true });

  const dir = await tempDir();
  const song = join(dir, 'Cortez - Feel (Stripped).mp3');

  execFileSync(ffmpegBin('ffmpeg'), [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-ss',
    String(FROM_S),
    '-t',
    String(SECONDS),
    '-i',
    join(CACHE, 'audio.mp3'),
    '-af',
    `afade=t=out:st=${SECONDS - 2}:d=2`,
    '-b:a',
    '192k',
    song,
  ]);

  // The wizard: lyrics, syllables, timing.
  const first = await launch();

  await first.page.setViewportSize(SIZE);
  await newProject(first, { dir, name: 'Feel (Stripped)', song });

  await first.page.getByRole('button', { name: 'Continue' }).click();
  await first.page.getByLabel('Lyrics').fill(await excerptLyrics());
  await shot(first.page, 'wizard-lyrics');
  await first.page.getByRole('button', { name: 'Continue' }).click();
  await shot(first.page, 'wizard-syllables');
  await first.page.getByRole('button', { name: 'Continue' }).click();
  await shot(first.page, 'wizard-timing');
  await first.page.getByRole('button', { name: 'Open in editor' }).click();
  await expect(first.page.getByRole('button', { name: 'Play' })).toBeEnabled();

  // Named after the song's tags ("Cortéz - Feel (Stripped)").
  const folder = join(dir, (await readdir(dir)).find((name) => name.endsWith('.lyra'))!);
  const times = await syllableTimes(folder);
  const { app, page } = await retimeAndReopen(first, folder, (l, k) => times[l]![k]!);

  await page.setViewportSize(SIZE);

  // An aurora behind the lyrics, then the editor halfway through "Please don't stand over here".
  await page.keyboard.press('2');
  await page.getByRole('radio', { name: 'Generated' }).check();
  await page.keyboard.press('1');
  await page.locator('body').press('Space');
  await expect.poll(() => positionMs(page), { timeout: 20_000, intervals: [50] }).toBeGreaterThan(9300);
  await page.locator('body').press('Space');
  await shot(page, 'editor');
  await page.keyboard.press('2');
  await shot(page, 'style');

  // The Render tab after a 1080p export; from that video the wipe as a GIF and the landing page's demo.
  const video = join(dir, 'Feel.mp4');

  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page
    .getByRole('radiogroup', { name: 'Resolution' })
    .getByRole('radio', { name: '1080p', exact: true })
    .check();
  await stubDialogs(app, { save: video });
  await page.getByRole('button', { name: 'Export…' }).click();
  await expect(page.getByTestId('queue-item').first().getByTestId('queue-done')).toBeVisible({
    timeout: 180_000,
  });
  await shot(page, 'render');
  await app.close();

  execFileSync(ffmpegBin('ffmpeg'), [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-ss',
    '7.4',
    '-t',
    '4.6',
    '-i',
    video,
    '-vf',
    'fps=15,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=96[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
    '-loop',
    '0',
    join(IMAGES, 'wipe.gif'),
  ]);

  // The whole excerpt with its sound, small enough to start playing at once, and a poster mid-wipe.
  await mkdir(SITE_MEDIA, { recursive: true });
  execFileSync(ffmpegBin('ffmpeg'), [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-i',
    video,
    '-c:v',
    'libx264',
    '-preset',
    'slow',
    '-crf',
    '26',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-movflags',
    '+faststart',
    join(SITE_MEDIA, 'demo.mp4'),
  ]);
  execFileSync(ffmpegBin('ffmpeg'), [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-ss',
    '9.4',
    '-i',
    video,
    '-frames:v',
    '1',
    '-q:v',
    '3',
    join(SITE_MEDIA, 'demo.jpg'),
  ]);
});
