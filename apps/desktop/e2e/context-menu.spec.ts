import { expect, test, type Page } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  choose,
  launch,
  retimeAndReopen,
  savedSyllables,
  setupProject,
  tempDir,
  type SavedSyllable,
} from './app';
import { makeBursts, serveTinyModel } from './models';

async function saved(page: Page, folder: string): Promise<SavedSyllable[]> {
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 5000 });

  return savedSyllables(folder);
}

test('context menu: right-click a syllable in the list or on the timeline to act on it, or on the selection it is in', async () => {
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, lyrics: 'one two three four\nfive six' });
  // 500 ms each from 1 s: "one" 1000–1500 … "five" 3000–3500.
  const { app, page } = await retimeAndReopen(first, folder, 500);
  const menu = page.getByTestId('syllable-menu');
  const syl = (text: string) => page.locator('.syl', { hasText: text });
  const list = page.getByLabel('Lyrics', { exact: true });

  // Empty space in the list has no menu.
  const box = (await list.boundingBox())!;

  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 20, { button: 'right' });
  await page.waitForTimeout(200);
  await expect(menu).toBeHidden();

  // Right-clicking a syllable selects it; the menu fine-tunes it.
  await syl('three').click({ button: 'right' });
  await expect(menu).toBeVisible();
  await expect(syl('three')).toHaveClass(/selected/);
  await expect(menu.getByRole('menuitem', { name: /^Auto-time line$/ })).toBeVisible();
  await menu.getByRole('menuitem', { name: /Fine-tune timing/ }).click();

  const dialog = page.getByTestId('syllable-timing');

  await expect(dialog.getByTestId('fine-tune-syllable')).toHaveText('three');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // The menu selects the line; right-clicking inside the selection keeps it, and Clear timing clears it all.
  await syl('two').click({ button: 'right' });
  await menu.getByRole('menuitem', { name: /Select the line/ }).click();
  await expect(page.locator('.syl.selected')).toHaveCount(4);
  await syl('four').click({ button: 'right' });
  await expect(page.locator('.syl.selected')).toHaveCount(4);
  await menu.getByRole('menuitem', { name: /Clear timing/ }).click();
  await expect(menu).toBeHidden();

  let syllables = await saved(page, folder);

  expect(syllables.map((s) => s.start)).toEqual([null, null, null, null, 3000, 3500]);
  await page.keyboard.press('Control+z');
  syllables = await saved(page, folder);
  expect(syllables.map((s) => s.start)).toEqual([1000, 1500, 2000, 2500, 3000, 3500]);

  // On the timeline (from −500 ms at 10 ms/px): "five" at x 350–400 becomes backing vocals with its line.
  const timeline = page.getByTestId('timeline');

  await timeline.click({ position: { x: 375, y: 125 }, button: 'right' });
  await expect(syl('five')).toHaveClass(/selected/);
  await expect(page.locator('.syl.selected')).toHaveCount(1);
  await menu.getByRole('menuitemcheckbox', { name: 'Backing vocals' }).click();
  await expect(page.locator('.line.backing')).toHaveCount(1);
  await expect(page.locator('.line.backing')).toContainText('five');

  // Nothing at 7 s on the timeline: no menu, and the playhead stays where it is.
  const position = await page.getByTestId('position').textContent();

  await timeline.click({ position: { x: 750, y: 125 }, button: 'right' });
  await page.waitForTimeout(200);
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('position')).toHaveText(position!);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('context menu: auto-times the selected lines at once, or opens the dialog to get a model first', async () => {
  test.setTimeout(60_000);
  const dir = await tempDir();
  const { server, env } = await serveTinyModel(dir);
  const launched = await launch(env);
  const { app, page } = launched;
  const song = join(dir, 'bursts.wav');

  makeBursts(song, [1, 2, 3, 4], 6);

  const folder = await setupProject(launched, { dir, song, lyrics: 'la la\nla la' });
  const menu = page.getByTestId('syllable-menu');
  const syl = page.locator('.syl');
  const starts = async () => (await savedSyllables(folder)).map((s) => s.start);
  const near = (expected: number[]) => (actual: (number | null)[]) =>
    actual.length === expected.length &&
    actual.every((t, i) => t !== null && Math.abs(t - expected[i]!) <= 40);

  await syl.nth(0).click();
  await syl.nth(3).click({ modifiers: ['Shift'] });
  await syl.nth(1).click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Auto-time 2 lines' }).click();

  // No model yet: the dialog opens to get one.
  const dialog = page.getByRole('dialog', { name: 'Automatic timing' });

  await expect(dialog).toBeVisible();
  await choose(page, dialog.getByRole('combobox', { name: 'Model' }), /^Tiny test model/);
  await dialog.getByRole('button', { name: 'Download model' }).click();
  await expect(dialog.getByRole('button', { name: 'Time automatically' })).toBeEnabled({ timeout: 15_000 });
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();

  // With the model, the lines are timed right away, and the inspector says how it went.
  await syl.nth(1).click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Auto-time 2 lines' }).click();
  await expect(page.getByTestId('inline-auto-time')).toContainText('4 syllables timed', { timeout: 30_000 });
  await expect.poll(async () => near([1000, 2000, 3000, 4000])(await starts())).toBe(true);
  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', 'Undo Automatic timing');

  // The note goes once the selection moves on.
  await syl.nth(0).click();
  await expect(page.getByTestId('inline-auto-time')).toBeHidden();

  await app.close();
  server.close();
  await rm(dir, { recursive: true, force: true });
});
