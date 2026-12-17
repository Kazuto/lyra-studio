import { _electron as electron, expect, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const appDir = join(__dirname, '..');

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  /** Where new projects go until a folder is chosen for one (LYRA_PROJECTS_DIR). */
  projects: string;
}

/**
 * Starts the built app (out/main/index.js), or the packaged one LYRA_APP_EXECUTABLE names (the smoke test in
 * CI), with its own settings and projects folder.
 */
export async function launch(env: Record<string, string> = {}): Promise<LaunchedApp> {
  const projects = env['LYRA_PROJECTS_DIR'] ?? (await tempDir());
  const executable = process.env['LYRA_APP_EXECUTABLE'];
  // Ubuntu 24.04 runners restrict unprivileged user namespaces, which the Chromium sandbox needs.
  const sandbox = process.env['CI'] && process.platform === 'linux' ? ['--no-sandbox'] : [];
  const app = await electron.launch({
    cwd: appDir,
    ...(executable
      ? { executablePath: executable, args: sandbox }
      : { args: [...sandbox, join(appDir, 'out/main/index.js')] }),
    env: {
      ...process.env,
      LYRA_TEST: '1',
      LYRA_USER_DATA: await tempDir(),
      LYRA_PROJECTS_DIR: projects,
      ...env,
    } as Record<string, string>,
  });
  const page = await app.firstWindow();

  await page.waitForLoadState('domcontentloaded');

  return { app, page, projects };
}

/** Makes the next native save/open dialog return `path` without showing anything (see `dialogDefaults`). */
/**
 * Answers the next file dialogs: `save`, `open` (files), `folder` (folder pickers; `open` without one),
 * `projects` (pickers that take several folders), and `message` boxes with the button at that index.
 */
export async function stubDialogs(
  app: ElectronApplication,
  paths: { save?: string; open?: string; folder?: string; projects?: string[]; message?: number },
): Promise<void> {
  await app.evaluate(({ dialog }, p) => {
    const g = globalThis as { dialogDefaults?: (string | undefined)[] };
    const record = (args: unknown[]) =>
      (g.dialogDefaults ??= []).push((args.at(-1) as { defaultPath?: string }).defaultPath);

    if (p.save)
      dialog.showSaveDialog = (async (...args: unknown[]) => (
        record(args),
        { canceled: false, filePath: p.save }
      )) as typeof dialog.showSaveDialog;

    if (p.open || p.folder || p.projects) {
      dialog.showOpenDialog = (async (...args: unknown[]) => {
        record(args);
        const properties = (args.at(-1) as { properties?: string[] }).properties ?? [];

        if (properties.includes('multiSelections') && p.projects)
          return { canceled: false, filePaths: p.projects };

        const folders = properties.includes('openDirectory');

        return { canceled: false, filePaths: [(folders ? p.folder : undefined) ?? p.open] };
      }) as typeof dialog.showOpenDialog;
    }

    if (p.message !== undefined) {
      const response = p.message;

      dialog.showMessageBox = (async () => ({
        response,
        checkboxChecked: false,
      })) as typeof dialog.showMessageBox;
    }
  }, paths);
}

/** Where each stubbed dialog would have opened, in order (`defaultPath`). */
/** Records what main hands the system to open (links, folders) instead of opening it; see `opened`. */
export async function stubShell(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ shell }) => {
    const g = globalThis as { opened?: string[] };
    const record = async (target: string) => void (g.opened ??= []).push(target);

    shell.openExternal = record as typeof shell.openExternal;
    shell.openPath = (async (target: string) => (await record(target), '')) as typeof shell.openPath;
  });
}

export function opened(app: ElectronApplication): Promise<string[]> {
  return app.evaluate(() => (globalThis as { opened?: string[] }).opened ?? []);
}

export function dialogDefaults(app: ElectronApplication): Promise<(string | undefined)[]> {
  return app.evaluate(() => (globalThis as { dialogDefaults?: (string | undefined)[] }).dialogDefaults ?? []);
}

/** Picks the option `name` of a select (its list opens in a portal, outside the trigger). */
export async function choose(page: Page, trigger: Locator, name: string | RegExp): Promise<void> {
  await trigger.click();
  await page.getByRole('option', { name, exact: typeof name === 'string' }).click();
  await expect(page.getByRole('listbox')).toHaveCount(0);
}

/**
 * Sets a slider to `value` with one click on its track, as a hand would (one gesture, one undo step).
 * Where a pixel spans more than one step the click lands on a whole pixel, so arrow keys (the click
 * focused the thumb) take it the last steps. The track is measured once it stands still: in a popover
 * that has just opened, it starts off-screen until the popover is placed, then zooms in.
 */
export async function setSlider(thumb: Locator, value: number): Promise<void> {
  const min = Number(await thumb.getAttribute('aria-valuemin'));
  const max = Number(await thumb.getAttribute('aria-valuemax'));
  const slider = thumb.locator('xpath=ancestor::*[@data-slot="slider"][1]');

  // Only the checks of a click, which wait until it hasn't moved for two frames.
  await slider.click({ trial: true });

  const box = (await slider.boundingBox())!;
  const now = async () => Number(await thumb.getAttribute('aria-valuenow'));

  await thumb.page().mouse.click(box.x + ((value - min) / (max - min)) * box.width, box.y + box.height / 2);

  for (let i = 0; i < 10 && (await now()) !== value; i++)
    await thumb.press((await now()) < value ? 'ArrowRight' : 'ArrowLeft');

  await expect(thumb).toHaveAttribute('aria-valuenow', String(value));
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
export function makeTone(path: string, seconds: number, tags: Record<string, string> = {}): void {
  execFileSync(ffmpegBin('ffmpeg'), [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `sine=frequency=440:duration=${seconds}:sample_rate=44100`,
    ...Object.entries(tags).flatMap(([key, value]) => ['-metadata', `${key}=${value}`]),
    '-ac',
    '2',
    '-b:a',
    '192k',
    path,
  ]);
}

/**
 * New project with `song`, titled `name` and kept in `dir`, on the wizard's song step. Returns the
 * folder it gets once that step is left.
 */
export async function newProject(
  { app, page }: LaunchedApp,
  o: { dir: string; name: string; song: string },
): Promise<string> {
  await stubDialogs(app, { open: o.song, folder: o.dir });
  await page.getByRole('button', { name: 'New project…' }).click();
  await page.getByRole('button', { name: 'Import song…' }).click();
  await expect(page.getByTestId('song-info')).toBeVisible();
  await page.getByLabel('Title').fill(o.name);
  const saveTo = page.getByRole('button', { name: 'Save to' });

  await saveTo.click();
  await expect(saveTo).toContainText(basename(o.dir));

  return join(o.dir, `${o.name}.lyra`);
}

/** New project with a generated tone (or `song`) and the given lyrics, through the wizard into the workspace. */
export async function setupProject(
  launched: LaunchedApp,
  o: { dir: string; name?: string; seconds?: number; song?: string; lyrics: string },
): Promise<string> {
  const { page } = launched;
  let song = o.song;

  if (!song) {
    song = join(o.dir, 'tone.mp3');
    makeTone(song, o.seconds ?? 20);
  }

  const folder = await newProject(launched, { dir: o.dir, name: o.name ?? 'Song', song });

  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Lyrics').fill(o.lyrics);
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Open in editor' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();

  return folder;
}

export interface SavedSyllable {
  text: string;
  start: number | null;
  end: number | null;
  singerId?: string;
}
type SavedDoc = {
  lines: { words: { syllables: SavedSyllable[] }[] }[];
  paging: { mode: string };
  style: { font: { family: string } };
};
const syllablesOf = (doc: SavedDoc) => doc.lines.flatMap((l) => l.words.flatMap((w) => w.syllables));

/** The syllables of the project as saved on disk, in singing order. */
export async function savedSyllables(folder: string): Promise<SavedSyllable[]> {
  return syllablesOf(JSON.parse(await readFile(join(folder, 'project.json'), 'utf8')) as SavedDoc);
}

/** [start, end] of a syllable, given its line and its position in that line. */
export type Timing = (line: number, k: number) => [number, number];

/**
 * Closes the app, times every syllable and reopens the project. A number times all syllables back
 * to back, that many ms each, from 1 s. `edit` can change the saved project further.
 */
export async function retimeAndReopen(
  launched: LaunchedApp,
  folder: string,
  timing: number | Timing,
  env: Record<string, string> = {},
  edit: (doc: SavedDoc) => void = () => {},
): Promise<LaunchedApp> {
  await launched.app.close();
  const file = join(folder, 'project.json');
  const doc = JSON.parse(await readFile(file, 'utf8')) as SavedDoc;
  let i = 0;

  doc.lines.forEach((line, l) => {
    let k = 0;

    for (const s of line.words.flatMap((w) => w.syllables)) {
      [s.start, s.end] =
        typeof timing === 'number' ? [1000 + i * timing, 1000 + (i + 1) * timing] : timing(l, k);
      i++;
      k++;
    }
  });
  edit(doc);
  await writeFile(file, `${JSON.stringify(doc, null, 2)}\n`);
  const again = await launch(env);

  await stubDialogs(again.app, { open: folder });
  await again.page.getByRole('button', { name: 'Open project…' }).click();
  await expect(again.page.getByTestId('timeline')).toBeVisible();
  // Until the audio is loaded the duration is 0, so seeks would clamp to the start.
  await expect(again.page.getByRole('button', { name: 'Play' })).toBeEnabled();

  return again;
}
