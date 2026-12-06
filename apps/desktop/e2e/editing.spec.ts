// Editing after tapping: seeking from the timeline, moving and clearing tapped syllables, editing
// lyrics without losing timing, and calibration keys.
import { expect, test, type Page } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { launch, retimeAndReopen, savedSyllables, setupProject, tempDir, type LaunchedApp } from './app';

// Back to back from 1 s, 500 ms each. The timeline starts at −500 ms with 10 ms/px, so "one" spans
// x 150–200, "two" 200–250, "three" 250–300, "four" 300–350.
async function timedProject(): Promise<{ launched: LaunchedApp; folder: string; dir: string }> {
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, lyrics: 'one two three four' });

  return { launched: await retimeAndReopen(first, folder, 500), folder, dir };
}

async function saved(page: Page, folder: string): Promise<string[]> {
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 5000 });

  return (await savedSyllables(folder)).map((s) => `${s.text} ${s.start ?? '-'}-${s.end ?? '-'}`);
}

test('clicking the waveform while paused moves the playhead', async () => {
  const { launched, dir } = await timedProject();
  const { app, page } = launched;
  const timeline = page.getByTestId('timeline');

  await timeline.click({ position: { x: 400, y: 60 } });
  await page.waitForTimeout(200);
  const playhead = await timeline.evaluate((c: HTMLCanvasElement) => {
    const dpr = c.width / c.getBoundingClientRect().width;

    return [...c.getContext('2d')!.getImageData(Math.round(400 * dpr), Math.round(3 * dpr), 1, 1).data];
  });

  // The playhead's head is --primary, about #a68af9.
  expect(playhead[2]).toBeGreaterThan(220);
  expect(playhead[0]).toBeLessThan(190);
  expect(playhead[1]).toBeLessThan(165);
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('a tapped syllable between neighbours can be dragged: it slides, the neighbours follow', async () => {
  const { launched, folder, dir } = await timedProject();
  const { app, page } = launched;
  const box = (await page.getByTestId('timeline').boundingBox())!;

  await page.mouse.move(box.x + 225, box.y + 125);
  await page.mouse.down();
  await page.mouse.move(box.x + 235, box.y + 125, { steps: 5 });
  await page.mouse.up();
  expect(await saved(page, folder)).toEqual(['one 1000-1600', 'two 1600-2100', 'three 2100-2500', 'four 2500-3000']);
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('Delete clears the timing of the selected range', async () => {
  const { launched, folder, dir } = await timedProject();
  const { app, page } = launched;

  await page.locator('.syl', { hasText: 'three' }).click();
  await page.locator('.syl', { hasText: 'four' }).click({ modifiers: ['Shift'] });
  await expect(page.locator('.syl.selected')).toHaveCount(2);
  await page.keyboard.press('Delete');
  expect(await saved(page, folder)).toEqual(['one 1000-1500', 'two 1500-2000', 'three ---', 'four ---']);
  await page.keyboard.press('Control+z');
  expect(await saved(page, folder)).toEqual(['one 1000-1500', 'two 1500-2000', 'three 2000-2500', 'four 2500-3000']);
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('editing one word of the lyrics only clears that word', async () => {
  const { launched, folder, dir } = await timedProject();
  const { app, page } = launched;

  await page.getByRole('button', { name: 'Edit lyrics…' }).click();
  await page.getByLabel('Lyrics').fill('one two tree four');
  await page.getByRole('button', { name: 'Continue' }).click();
  const confirm = page.getByRole('alertdialog', { name: 'Lose timing?' });

  await expect(confirm).toContainText('1 timed syllable loses its timing');
  await confirm.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Open in editor' }).click();
  expect(await saved(page, folder)).toEqual(['one 1000-1500', 'two 1500-2000', 'tree ---', 'four 2500-3000']);
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('during calibration, Enter taps instead of starting playback or tapping', async () => {
  const { launched, dir } = await timedProject();
  const { app, page } = launched;

  await page.getByRole('button', { name: 'Tap calibration' }).click();
  await page.getByRole('button', { name: 'Start' }).click();
  await expect(page.getByRole('button', { name: 'Tap! (0)' })).toBeVisible();

  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
  }

  await expect(page.getByRole('button', { name: 'Tap! (3)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Stop tapping' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();
  await app.close();
  await rm(dir, { recursive: true, force: true });
});
