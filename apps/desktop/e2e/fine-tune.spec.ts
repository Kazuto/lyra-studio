import { expect, test, type Locator, type Page } from '@playwright/test';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  launch,
  makeTone,
  retimeAndReopen,
  savedSyllables,
  setupProject,
  tempDir,
  type SavedSyllable,
} from './app';

async function saved(page: Page, folder: string): Promise<SavedSyllable[]> {
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 5000 });

  return savedSyllables(folder);
}

const times = (syllables: SavedSyllable[]) => syllables.map((s) => [s.start, s.end]);

/** Where `locator` is once the dialog has finished zooming in. */
async function settledBox(
  page: Page,
  locator: Locator,
): Promise<{ x: number; y: number; width: number; height: number }> {
  let last = await locator.boundingBox();

  for (;;) {
    await page.waitForTimeout(50);
    const box = await locator.boundingBox();

    if (box && last && box.x === last.x && box.width === last.width) return box;

    last = box;
  }
}

async function positionMs(page: Page): Promise<number> {
  const m = /(\d+):(\d+)\.(\d+)/.exec((await page.getByTestId('position').textContent()) ?? '');

  return m ? Number(m[1]) * 60_000 + Number(m[2]) * 1000 + Number(m[3]) : NaN;
}

test('fine-tune: nudge, type and drag a syllable’s ends; Apply is one undo step, Cancel takes it all back', async () => {
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, lyrics: 'one two three four' });
  // 500 ms each from 1 s, back to back: "two" is 1500–2000.
  const { app, page } = await retimeAndReopen(first, folder, 500);
  const dialog = page.getByTestId('syllable-timing');
  const start = dialog.getByLabel('Start', { exact: true });
  const end = dialog.getByLabel('End', { exact: true });
  const before = times(await savedSyllables(folder));

  await page.locator('.syl', { hasText: 'two' }).click();
  await page.keyboard.press('f');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('heading')).toHaveText('Syllable timing · Line 1');
  await expect(dialog.getByTestId('fine-tune-syllable')).toHaveText('two');
  await expect(dialog.getByRole('button', { name: /^Looping/ })).toHaveText('Looping 0:01.35 – 0:02.15');
  await expect(
    dialog.getByRole('radiogroup', { name: 'Loop speed' }).getByRole('radio', { name: '0.5×' }),
  ).toBeChecked();

  // ← → move the start, with Shift the end; a touching neighbour moves along unless Alt is held.
  await page.keyboard.press('ArrowRight');
  await expect(start).toHaveValue('0:01.510');
  await page.keyboard.press('Shift+ArrowLeft');
  await expect(end).toHaveValue('0:01.990');
  await page.keyboard.press('Alt+ArrowRight');
  await expect(start).toHaveValue('0:01.520');
  await end.fill('1.9');
  await end.press('Enter');
  await expect(end).toHaveValue('0:01.900');
  await expect(dialog.getByTestId('fine-tune-length')).toHaveText('380 ms');
  await expect(dialog.getByRole('button', { name: /^Looping/ })).toHaveText('Looping 0:01.37 – 0:02.05');
  await dialog.getByRole('button', { name: 'Start 10 ms later' }).click({ modifiers: ['Shift'] });
  await expect(start).toHaveValue('0:01.521');

  // The edits show in the project while the dialog is open…
  await expect
    .poll(async () => times(await savedSyllables(folder)).slice(0, 3), { timeout: 5000 })
    .toEqual([
      [1000, 1510],
      [1521, 1900],
      [1900, 2500],
    ]);

  // Reset takes them back and keeps the dialog open; Cancel takes back the rest, leaving nothing to undo or redo.
  await dialog.getByRole('button', { name: 'Reset' }).click();
  await expect(start).toHaveValue('0:01.500');
  await expect(end).toHaveValue('0:02.000');
  await expect(dialog.getByRole('button', { name: 'Reset' })).toBeDisabled();
  await page.keyboard.press('ArrowRight');
  await expect(start).toHaveValue('0:01.510');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog).toBeHidden();
  expect(times(await saved(page, folder))).toEqual(before);
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeDisabled();
  await expect(
    page.getByRole('radiogroup', { name: 'Speed' }).getByRole('radio', { name: '1×' }),
  ).toBeChecked();

  // From the inspector this time: drag the start 100 ms later on the waveform, step to the next syllable,
  // nudge its end, and Apply.
  await page.getByRole('button', { name: 'Fine-tune timing…' }).click();
  await expect(dialog).toBeVisible();
  const zoom = dialog.getByTestId('syllable-zoom');
  const box = await settledBox(page, zoom);
  // The view shows 1200 ms (the loop, 1350–2150, half again as wide) from 1150 ms.
  const x = (t: number) => box.x + ((t - 1150) / 1200) * box.width;

  await page.mouse.move(x(1500), box.y + 120);
  await page.mouse.down();
  await page.mouse.move(x(1600), box.y + 120, { steps: 8 });
  await page.mouse.up();
  await expect(start).toHaveValue(/^0:01\.(59\d|60\d)$/);
  await page.keyboard.press('ArrowDown');
  await expect(dialog.getByTestId('fine-tune-syllable')).toHaveText('three');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(end).toHaveValue('0:02.510');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog).toBeHidden();

  let syl = await saved(page, folder);

  expect(syl[0]!.end).toBe(syl[1]!.start);
  expect(syl[1]!.start).toBeGreaterThanOrEqual(1590);
  expect(syl[1]!.start).toBeLessThanOrEqual(1610);
  expect([syl[2]!.end, syl[3]!.start]).toEqual([2510, 2510]);

  await page.keyboard.press('Control+z');
  syl = await saved(page, folder);
  expect(times(syl)).toEqual(before);

  // The pre-roll is remembered. The selection is on "three" (2000–2500) now.
  await page.keyboard.press('f');
  await dialog.getByLabel('Pre-roll').fill('300');
  await dialog.getByLabel('Pre-roll').press('Enter');
  await expect(dialog.getByRole('button', { name: /^Looping/ })).toHaveText('Looping 0:01.70 – 0:02.65');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.keyboard.press('f');
  await expect(dialog.getByLabel('Pre-roll')).toHaveValue('300');

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('fine-tune: the loop plays round the syllable, slowed down, from the vocal stem where there is one', async () => {
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, lyrics: 'one two three four' });

  await mkdir(join(folder, 'stems'), { recursive: true });
  makeTone(join(folder, 'stems/vocals.mp3'), 20);
  const { app, page } = await retimeAndReopen(first, folder, 500, {}, (doc) => {
    const audio = (doc as unknown as { audio: Record<string, unknown> }).audio;

    audio['vocals'] = { path: 'stems/vocals.mp3', durationMs: 20_000, sampleRate: 44_100, channels: 2 };
  });
  const dialog = page.getByTestId('syllable-timing');
  const listen = dialog.getByRole('radiogroup', { name: 'Listen to' });

  await page.locator('.syl', { hasText: 'two' }).click();
  await page.keyboard.press('f');
  await expect(listen.getByRole('radio', { name: 'Vocals' })).toBeChecked();
  await expect(dialog.getByText('Preparing the vocals…')).toBeHidden({ timeout: 15_000 });
  await expect(dialog.getByRole('button', { name: 'Pause' })).toBeVisible();

  // Over two seconds at half speed (the loop is 800 ms long), playback stays in 1350–2150 ms and comes round again.
  const seen: number[] = [];

  for (let i = 0; i < 40; i++) {
    seen.push(await positionMs(page));
    await page.waitForTimeout(50);
  }

  expect(Math.min(...seen)).toBeGreaterThanOrEqual(1300);
  expect(Math.max(...seen)).toBeLessThanOrEqual(2200);
  expect(seen.some((t, i) => i > 0 && t < seen[i - 1]! - 300)).toBe(true);

  // The full mix, and the loop turned off: playback goes on past it.
  await listen.getByRole('radio', { name: 'Full mix' }).click();
  await expect(listen.getByRole('radio', { name: 'Full mix' })).toBeChecked();
  await dialog.getByRole('button', { name: /^Looping/ }).click();
  await expect.poll(() => positionMs(page), { timeout: 5000 }).toBeGreaterThan(2300);

  // Closing stops playback and puts the playhead on the syllable.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await expect(page.getByTestId('position')).toContainText('0:01.500');

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
