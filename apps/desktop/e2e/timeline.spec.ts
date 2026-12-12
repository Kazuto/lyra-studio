import { expect, test, type Page } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { launch, retimeAndReopen, savedSyllables, setupProject, tempDir, type SavedSyllable } from './app';
import './test-api';

async function saved(page: Page, folder: string): Promise<SavedSyllable[]> {
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 5000 });

  return savedSyllables(folder);
}

/** Drags on the timeline's syllable lane from x to x + dx (CSS px relative to the canvas). */
async function dragLane(page: Page, x: number, dx: number, modifiers: string[] = []): Promise<void> {
  const box = (await page.getByTestId('timeline').boundingBox())!;
  const y = box.y + 125;

  for (const m of modifiers) await page.keyboard.down(m);

  await page.mouse.move(box.x + x, y);
  await page.mouse.down();
  await page.mouse.move(box.x + x + dx, y, { steps: 10 });
  await page.mouse.up();

  for (const m of modifiers) await page.keyboard.up(m);
}

/** Drags on the timeline from (x, y) by (dx, dy), in CSS px relative to the canvas. */
async function dragBy(page: Page, x: number, y: number, dx: number, dy: number): Promise<void> {
  const box = (await page.getByTestId('timeline').boundingBox())!;

  await page.mouse.move(box.x + x, box.y + y);
  await page.mouse.down();
  await page.mouse.move(box.x + x + dx, box.y + y + dy, { steps: 10 });
  await page.mouse.up();
}

test('timeline: drag a linked edge, undo restores it; dragging a block snaps to the playhead', async () => {
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, lyrics: 'one two three four' });
  const { app, page } = await retimeAndReopen(first, folder, 500);

  // View starts at −500 ms with 10 ms/px: "one" spans x 150–200, "two" 200–250.
  await dragLane(page, 199, -20);
  let syl = await saved(page, folder);

  expect([syl[0]!.end, syl[1]!.start]).toEqual([1300, 1300]);
  await page.keyboard.press('Control+z');
  syl = await saved(page, folder);
  expect([syl[0]!.end, syl[1]!.start]).toEqual([1500, 1500]);

  // Put the playhead at 3480 ms (x 398), then drag "four" (2500–3000, x 300–350) right by 95 px: its
  // start would land at 3450, 3 px from the playhead, and snaps onto it.
  await page.getByTestId('timeline').click({ position: { x: 398, y: 60 } });
  await dragLane(page, 325, 95);
  syl = await saved(page, folder);
  expect(syl[3]!.start).toBe(3480);
  expect(syl[3]!.end).toBe(3980);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('timeline: a lane per singer; syllables, a word or a line dragged to the other singer', async () => {
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, lyrics: '[Mira]\nhel/lo world\n[Theo]\nsing a/long' });
  const { app, page } = await retimeAndReopen(first, folder, 500);
  const timeline = page.getByTestId('timeline');
  const theo = page.locator('[data-singer="Theo"]');
  const singing = page.locator('.line', { has: page.locator('.syl', { hasText: 'sing' }) }).locator('.singer-dot');

  // The view starts at −500 ms with 10 ms/px: "hel" spans x 150–200, "lo" 200–250, "world" 250–300,
  // "sing" 300–350, "a" 350–400, "long" 400–450. Mira's lane is at y 94–142, Theo's at 142–190.
  await expect(page.locator('.singer-lane')).toHaveText(['Mira', 'Theo']);

  // Straight down, "lo" goes to Theo and keeps its time.
  await dragBy(page, 225, 118, 0, 48);
  await expect(theo).toHaveText(['lo']);
  let syl = await saved(page, folder);

  expect(syl[1]).toMatchObject({ start: 1500, end: 2000, singerId: expect.any(String) });
  await page.keyboard.press('Control+z');
  await expect(theo).toHaveCount(0);

  // A double-click picks up the word.
  await timeline.dblclick({ position: { x: 175, y: 118 } });
  await dragBy(page, 175, 118, 2, 48);
  await expect(theo).toHaveText(['hel', 'lo']);

  // Sideways moves the time, not the singer: "long" goes 300 ms later.
  await dragBy(page, 425, 166, 30, 3);
  syl = await saved(page, folder);
  expect(syl[5]).toMatchObject({ start: 3800, end: 4300 });
  expect(syl[5]!.singerId).toBeUndefined();

  // A triple-click picks up Theo's line, and on Mira's lane it is all hers.
  await timeline.click({ position: { x: 325, y: 166 }, clickCount: 3 });
  await dragBy(page, 325, 166, 0, -48);
  await expect(singing).toHaveAttribute('title', 'Mira');
  await expect(theo).toHaveText(['hel', 'lo']);
  await page.keyboard.press('Control+z');
  await expect(singing).toHaveAttribute('title', 'Theo');

  // The lyrics list picks up words and lines the same way.
  await page.locator('.syl', { hasText: 'world' }).dblclick();
  await expect(page.locator('.syl.selected')).toHaveText(['world']);
  await page.locator('.syl', { hasText: 'sing' }).click({ clickCount: 3 });
  await expect(page.locator('.syl.selected')).toHaveText(['sing', 'a', 'long']);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('timeline stays fast with 3000 syllables during playback and drags', async () => {
  test.setTimeout(120_000);
  const dir = await tempDir();
  const lyrics = Array.from({ length: 300 }, () => 'la la la la la la la la la la').join('\n');
  const first = await launch();
  const folder = await setupProject(first, { dir, seconds: 330, lyrics });
  const { app, page } = await retimeAndReopen(first, folder, 100);

  // Zoomed out so many syllables are on screen at once.
  const box = (await page.getByTestId('timeline').boundingBox())!;

  await page.mouse.move(box.x + 100, box.y + 60);
  await page.keyboard.down('Control');

  for (let i = 0; i < 5; i++) await page.mouse.wheel(0, 300);

  await page.keyboard.up('Control');

  await page.evaluate(() => window.__lyraTest.resetTimelineStats());
  await page.locator('body').press('Space');
  await page.waitForTimeout(2000);
  await page.locator('body').press('Space');

  for (let i = 0; i < 3; i++) await dragLane(page, 300 + i * 40, 15);

  const stats = await page.evaluate(() => window.__lyraTest.timelineStats());
  const avg = stats.totalMs / stats.frames;

  console.log(`timeline: ${stats.frames} frames, avg ${avg.toFixed(2)} ms, max ${stats.maxMs.toFixed(2)} ms`);
  expect(stats.frames).toBeGreaterThan(30);
  expect(avg).toBeLessThan(8); // well inside a 16.7 ms frame
  expect(stats.maxMs).toBeLessThan(16);
  await app.close();
  await rm(dir, { recursive: true, force: true });
});
