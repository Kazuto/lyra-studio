import { expect, test } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { launch, retimeAndReopen, savedSyllables, setupProject, tempDir } from './app';

test('tap timing with → and ↓ is one undo step, and the preview wipes the sung part', async () => {
  const dir = await tempDir();
  const launched = await launch();
  const { page } = launched;
  const folder = await setupProject(launched, { dir, lyrics: 'one two three four' });

  await page.locator('body').press('Enter'); // tap from the start (no selection)
  await expect(page.getByRole('button', { name: 'Stop tapping (Esc)' })).toBeVisible();
  await page.waitForTimeout(500);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(400);
  }
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Tap timing from selection (Enter)' })).toBeVisible();
  await expect(page.locator('.save-state')).toHaveText('saved', { timeout: 5000 });

  const syl = await savedSyllables(folder);
  console.log('tapped:', syl.map((s) => `${s.text} ${s.start}-${s.end}`).join(', '));
  expect(syl.every((s) => s.start !== null && s.end !== null)).toBe(true);
  for (let i = 1; i < 4; i++) {
    expect(syl[i]!.start).toBe(syl[i - 1]!.end); // → ends the previous syllable where the next starts
    expect(Math.abs(syl[i]!.start! - syl[i - 1]!.start! - 400)).toBeLessThan(80);
  }
  expect(Math.abs(syl[3]!.end! - syl[3]!.start! - 400)).toBeLessThan(80);
  expect(syl[0]!.start!).toBeGreaterThan(300);
  expect(syl[0]!.start!).toBeLessThan(1000);

  // Seek to the start of "three": "one two" are sung (blue), the rest is not.
  await page.locator('.syl', { hasText: 'three' }).click();
  await page.waitForTimeout(300);
  const blue = await page.getByTestId('preview').evaluate((c: HTMLCanvasElement) => {
    const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i]! < 90 && data[i + 1]! > 90 && data[i + 1]! < 160 && data[i + 2]! > 220) n++;
    return n;
  });
  expect(blue).toBeGreaterThan(500);

  // The whole tap session undoes in one step.
  await page.keyboard.press('Control+z');
  await expect(page.locator('.syl.timed')).toHaveCount(0);
  await launched.app.close();
  await rm(dir, { recursive: true, force: true });
});

test('clicking a syllable while tapping restarts tapping there', async () => {
  const dir = await tempDir();
  const launched = await launch();
  const { page } = launched;
  await setupProject(launched, { dir, lyrics: 'one two three four' });

  await page.locator('body').press('Enter');
  await page.waitForTimeout(300);
  await page.keyboard.press('ArrowRight'); // "one" starts
  await page.keyboard.press('ArrowRight'); // "two" starts
  await expect(page.locator('.syl.current')).toHaveText('two');
  await page.locator('.syl', { hasText: 'one' }).click();
  await expect(page.getByRole('button', { name: 'Stop tapping (Esc)' })).toBeVisible();
  await expect(page.locator('.syl.current')).toHaveText('one');
  await page.keyboard.press('Escape');
  await expect(page.locator('.syl.selected')).toHaveText('one');
  await launched.app.close();
  await rm(dir, { recursive: true, force: true });
});

test('retapping cleared lines continues past them: playback keeps going until Esc', async () => {
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, lyrics: 'one two\nthree four\nfive six' });
  const { app, page } = await retimeAndReopen(first, folder, 500); // one 1.0 s … six 3.5–4.0 s

  // Clear the first two lines, then tap them again from the start of the selection.
  await page.locator('.syl', { hasText: 'one' }).click();
  await page.locator('.syl', { hasText: 'four' }).click({ modifiers: ['Shift'] });
  await page.keyboard.press('Delete');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('ArrowRight'); // one, two, three, four start
    await page.waitForTimeout(300);
  }
  // → past the cleared lines: ends "four" and goes on with "five"; playback continues.
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  await expect(page.getByRole('button', { name: 'Stop tapping (Esc)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await expect(page.locator('.syl.current')).toHaveText('five');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Play' })).toBeVisible();

  await expect(page.locator('.save-state')).toHaveText('saved', { timeout: 5000 });
  const syl = await savedSyllables(folder);
  expect(syl.slice(0, 5).every((s) => s.start !== null && s.end !== null)).toBe(true);
  expect(syl[3]!.end).toBe(syl[4]!.start);
  expect([syl[5]!.start, syl[5]!.end]).toEqual([3500, 4000]); // not reached: untouched
  await page.locator('.syl', { hasText: 'six' }).click();
  await expect(page.locator('.syl.selected')).toHaveText('six');
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('→ after the last syllable of the song ends tapping but the music plays on', async () => {
  const dir = await tempDir();
  const launched = await launch();
  const { page } = launched;
  await setupProject(launched, { dir, lyrics: 'one two' });
  await page.locator('body').press('Enter');
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(250);
    await page.keyboard.press('ArrowRight'); // one, two, then end of two
  }
  await expect(page.getByRole('button', { name: 'Tap timing from selection (Enter)' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await launched.app.close();
  await rm(dir, { recursive: true, force: true });
});
