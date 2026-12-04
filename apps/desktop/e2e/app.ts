import { _electron as electron, expect, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const appDir = join(__dirname, '..');

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
}

export async function launch(env: Record<string, string> = {}): Promise<LaunchedApp> {
  const app = await electron.launch({
    cwd: appDir,
    // Ubuntu 24.04 runners restrict unprivileged user namespaces, which the Chromium sandbox needs.
    args: [...(process.env['CI'] ? ['--no-sandbox'] : []), join(appDir, 'out/main/index.js')],
    env: { ...process.env, LYRA_TEST: '1', LYRA_USER_DATA: await tempDir(), ...env } as Record<string, string>,
  });
  const page = await app.firstWindow();
  await page.waitForLoadState('domcontentloaded');
  return { app, page };
}

/** Makes the next native save/open dialog return `path` without showing anything (see `dialogDefaults`). */
export async function stubDialogs(app: ElectronApplication, paths: { save?: string; open?: string }): Promise<void> {
  await app.evaluate(({ dialog }, p) => {
    const g = globalThis as { dialogDefaults?: (string | undefined)[] };
    const record = (args: unknown[]) => (g.dialogDefaults ??= []).push((args.at(-1) as { defaultPath?: string }).defaultPath);
    if (p.save) dialog.showSaveDialog = (async (...args: unknown[]) => (record(args), { canceled: false, filePath: p.save })) as typeof dialog.showSaveDialog;
    if (p.open) dialog.showOpenDialog = (async (...args: unknown[]) => (record(args), { canceled: false, filePaths: [p.open] })) as typeof dialog.showOpenDialog;
  }, paths);
}

/** Where each stubbed dialog would have opened, in order (`defaultPath`). */
export function dialogDefaults(app: ElectronApplication): Promise<(string | undefined)[]> {
  return app.evaluate(() => (globalThis as { dialogDefaults?: (string | undefined)[] }).dialogDefaults ?? []);
}

export function tempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'lyra-e2e-'));
}

/** Path of the bundled ffmpeg or ffprobe (see scripts/fetch-ffmpeg.mjs). */
export function ffmpegBin(tool: 'ffmpeg' | 'ffprobe'): string {
  const exe = process.platform === 'win32' ? `${tool}.exe` : tool;
  return join(appDir, 'resources/bin', `${process.platform}-${process.arch}`, exe);
}

/** A stereo test tone, encoded by the bundled ffmpeg. */
export function makeTone(path: string, seconds: number): void {
  execFileSync(ffmpegBin('ffmpeg'), [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}:sample_rate=44100`,
    '-ac', '2', '-b:a', '192k', path,
  ]);
}

/** New project with a generated tone (or `song`) and the given lyrics, through the wizard into the workspace. */
export async function setupProject(
  { app, page }: LaunchedApp,
  o: { dir: string; name?: string; seconds?: number; song?: string; lyrics: string },
): Promise<string> {
  let song = o.song;
  if (!song) {
    song = join(o.dir, 'tone.mp3');
    makeTone(song, o.seconds ?? 20);
  }
  const folder = join(o.dir, `${o.name ?? 'Song'}.lyra`);
  await stubDialogs(app, { save: folder, open: song });
  await page.getByRole('button', { name: 'New project…' }).click();
  await page.getByRole('button', { name: 'Import song…' }).click();
  await expect(page.getByTestId('song-info')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Lyrics').fill(o.lyrics);
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Start timing' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();
  return folder;
}

export interface SavedSyllable {
  text: string;
  start: number | null;
  end: number | null;
}
type SavedDoc = { lines: { words: { syllables: SavedSyllable[] }[] }[] };
const syllablesOf = (doc: SavedDoc) => doc.lines.flatMap((l) => l.words.flatMap((w) => w.syllables));

/** The syllables of the project as saved on disk, in singing order. */
export async function savedSyllables(folder: string): Promise<SavedSyllable[]> {
  return syllablesOf(JSON.parse(await readFile(join(folder, 'project.json'), 'utf8')) as SavedDoc);
}

/** [start, end] of a syllable, given its line and its position in that line. */
export type Timing = (line: number, k: number) => [number, number];

/**
 * Closes the app, times every syllable and reopens the project. A number times all syllables back
 * to back, that many ms each, from 1 s.
 */
export async function retimeAndReopen(
  launched: LaunchedApp,
  folder: string,
  timing: number | Timing,
  env: Record<string, string> = {},
): Promise<LaunchedApp> {
  await launched.app.close();
  const file = join(folder, 'project.json');
  const doc = JSON.parse(await readFile(file, 'utf8')) as SavedDoc;
  let i = 0;
  doc.lines.forEach((line, l) => {
    let k = 0;
    for (const s of line.words.flatMap((w) => w.syllables)) {
      [s.start, s.end] = typeof timing === 'number' ? [1000 + i * timing, 1000 + (i + 1) * timing] : timing(l, k);
      i++;
      k++;
    }
  });
  await writeFile(file, `${JSON.stringify(doc, null, 2)}\n`);
  const again = await launch(env);
  await stubDialogs(again.app, { open: folder });
  await again.page.getByRole('button', { name: 'Open project…' }).click();
  await expect(again.page.getByTestId('timeline')).toBeVisible();
  // Until the audio is loaded the duration is 0, so seeks would clamp to the start.
  await expect(again.page.getByRole('button', { name: 'Play' })).toBeEnabled();
  return again;
}
