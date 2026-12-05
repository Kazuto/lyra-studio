import { expect, test } from '@playwright/test';
import { readdir, readFile, rm } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { launch, makeTone, stubDialogs, tempDir } from './app';

test('wizard: song → lyrics → syllables → workspace, and reopening skips the wizard', async () => {
  const dir = await tempDir();
  const song = join(dir, 'tone.mp3');

  makeTone(song, 10);
  const folder = join(dir, 'Wizard.lyra');

  const { app, page } = await launch();

  await stubDialogs(app, { open: song, folder: dir });
  await page.getByRole('button', { name: 'New project…' }).click();
  const next = page.getByRole('button', { name: 'Continue' });

  await expect(next).toBeDisabled(); // no song yet
  await page.getByRole('button', { name: 'Import song…' }).click();
  await expect(page.getByTestId('song-info')).toHaveText('tone.mp3 · 0:10');
  await page.getByLabel('Title').fill('Wizard');
  await page.getByRole('button', { name: 'Save to' }).click();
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

  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Open in editor' }).click();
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

test('new projects go to the folder used last, named after the song, its tags filling in the title and artist', async () => {
  const [dir, elsewhere, userData] = await Promise.all([tempDir(), tempDir(), tempDir()]);
  const song = join(dir, 'tagged.mp3');

  makeTone(song, 8, { title: 'Lanterns: Live?', artist: 'The Testers' });
  const launched = await launch({ LYRA_USER_DATA: userData });
  const { app, page, projects } = launched;

  await stubDialogs(app, { open: song, folder: elsewhere });

  await page.getByRole('button', { name: 'New project…' }).click();
  const saveTo = page.getByRole('button', { name: 'Save to' });

  await expect(saveTo).toContainText(basename(projects));
  expect(await readdir(projects)).toEqual(['Untitled.lyra']);
  await page.getByRole('button', { name: 'Import song…' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('Lanterns: Live?');
  await expect(page.getByLabel('Artist')).toHaveValue('The Testers');
  await expect(page.getByText("Title and artist were read from the song's tags.")).toBeVisible();
  // Characters no folder name may have are left out.
  await expect(page.getByTestId('folder-name')).toHaveText('As “The Testers - Lanterns Live.lyra”');
  await expect(page.getByTestId('song-row').locator('.waveform')).toHaveCount(1);
  await page.getByTestId('stem-vocals').getByRole('button', { name: 'Add…' }).click();
  await expect(page.locator('.waveform')).toHaveCount(2);

  // Save to moves the project; leaving the step names it.
  await saveTo.click();
  await expect(saveTo).toContainText(basename(elsewhere));
  expect(await readdir(projects)).toEqual([]);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Lyrics')).toBeVisible();
  expect(await readdir(elsewhere)).toEqual(['The Testers - Lanterns Live.lyra']);

  // Back on the song step, a new title renames it again; the next project starts where this one went.
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByLabel('Title').fill('Renamed');
  await expect(page.getByTestId('folder-name')).toHaveText('As “The Testers - Renamed.lyra”');
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByLabel('Lyrics')).toBeVisible();
  expect(await readdir(elsewhere)).toEqual(['The Testers - Renamed.lyra']);
  await expect(page.locator('.project')).toHaveText('Renamed');

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'New project…' }).click();
  await expect(saveTo).toContainText(basename(elsewhere));
  expect((await readdir(elsewhere)).sort()).toEqual(['The Testers - Renamed.lyra', 'Untitled.lyra']);
  // Left untouched, a new project leaves nothing behind.
  await page.keyboard.press('Control+w');
  await expect(page.getByRole('region', { name: 'Recent projects' })).toBeVisible();
  await expect.poll(() => readdir(elsewhere)).toEqual(['The Testers - Renamed.lyra']);
  await app.close();
  await Promise.all([dir, elsewhere, userData, projects].map((d) => rm(d, { recursive: true, force: true })));
});
