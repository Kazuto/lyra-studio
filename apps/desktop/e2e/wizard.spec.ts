import { expect, test } from '@playwright/test';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { launch, makeTone, stubDialogs, tempDir } from './app';

test('wizard: song → lyrics → syllables → workspace, and reopening skips the wizard', async () => {
  const dir = await tempDir();
  const song = join(dir, 'tone.mp3');
  makeTone(song, 10);
  const folder = join(dir, 'Wizard.lyra');

  const { app, page } = await launch();
  await stubDialogs(app, { save: folder, open: song });
  await page.getByRole('button', { name: 'New project…' }).click();
  const next = page.getByRole('button', { name: 'Next' });
  await expect(next).toBeDisabled(); // no song yet
  await page.getByRole('button', { name: 'Import song…' }).click();
  await expect(page.getByTestId('song-info')).toHaveText('tone.mp3 · 0:10');
  await next.click();

  await page.getByLabel('Lyrics').fill('Hello beautiful world\nwe are singing\n\nwonderful to/night');
  await next.click();

  const word = (text: string) => page.locator(`.word[data-syllables="${text}"]`);
  await expect(word('beau|ti|ful')).toBeVisible();
  await expect(word('sing|ing')).toBeVisible();
  await expect(page.locator('.lines hr')).toHaveCount(1);
  await expect(page.getByText('3 lines · 8 words · 15 syllables')).toBeVisible();

  // Click the gap after "won" to join it with "der" (won|der|ful → wonder|ful), then undo.
  await word('won|der|ful').locator('.gap').nth(2).click();
  await expect(word('wonder|ful')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(word('won|der|ful')).toBeVisible();
  await page.keyboard.press('Control+Shift+z');
  await expect(word('wonder|ful')).toBeVisible();

  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Start timing' }).click();
  await expect(page.getByRole('button', { name: 'Edit lyrics…' })).toBeVisible();
  await app.close();

  const saved = JSON.parse(await readFile(join(folder, 'project.json'), 'utf8'));
  expect(saved.lines).toHaveLength(3);
  expect(saved.lines[2].words[0].syllables.map((s: { text: string }) => s.text)).toEqual(['wonder', 'ful']);

  const again = await launch();
  await stubDialogs(again.app, { open: folder });
  await again.page.getByRole('button', { name: 'Open project…' }).click();
  await expect(again.page.getByRole('button', { name: 'Edit lyrics…' })).toBeVisible();
  // Editing lyrics shows the text with non-default splits written out.
  await again.page.getByRole('button', { name: 'Edit lyrics…' }).click();
  await expect(again.page.getByLabel('Lyrics')).toHaveValue('Hello beautiful world\nwe are singing\n\nwonder/ful tonight');
  await again.app.close();
  await rm(dir, { recursive: true, force: true });
});
