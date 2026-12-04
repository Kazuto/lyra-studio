import { expect, test } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dialogDefaults, launch, makeTone, stubDialogs, tempDir } from './app';

test('stems: added in the wizard without touching the song, warned about, used by export, removable', async () => {
  const dir = await tempDir();
  const [song, vocals, instrumental] = ['tone.mp3', 'vocals.mp3', 'instrumental.mp3'].map((n) => join(dir, n)) as [string, string, string];
  makeTone(song, 10);
  makeTone(vocals, 10);
  makeTone(instrumental, 13);
  const folder = join(dir, 'Song.lyra');
  const { app, page } = await launch();

  await stubDialogs(app, { save: folder, open: song });
  await page.getByRole('button', { name: 'New project…' }).click();
  await page.getByRole('button', { name: 'Import song…' }).click();
  await expect(page.getByTestId('song-info')).toContainText('tone.mp3 · 0:10');

  const vocalRow = page.getByTestId('stem-vocals');
  const instrumentalRow = page.getByTestId('stem-instrumental');
  await stubDialogs(app, { open: vocals });
  await vocalRow.getByRole('button', { name: 'Add…' }).click();
  await expect(vocalRow).toContainText('vocals.mp3 · 0:10');
  await expect(vocalRow.getByRole('alert')).toHaveCount(0);
  await stubDialogs(app, { open: instrumental });
  await instrumentalRow.getByRole('button', { name: 'Add…' }).click();
  await expect(instrumentalRow).toContainText('instrumental.mp3 · 0:13');
  await expect(instrumentalRow.getByRole('alert')).toContainText('but the song is 0:10');
  await expect(page.getByTestId('song-info')).toContainText('tone.mp3 · 0:10');
  expect((await readdir(join(folder, 'stems'))).sort()).toEqual(['instrumental.mp3', 'vocals.mp3']);

  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Lyrics').fill('one two');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Start timing' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();

  await page.getByRole('button', { name: 'Export video…' }).click();
  await expect(page.getByRole('combobox', { name: /^Audio/ })).toHaveValue('instrumental');
  await page.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Audio files…' }).click();
  await vocalRow.getByRole('button', { name: 'Remove' }).click();
  await expect(vocalRow).toContainText('None');
  await page.getByRole('button', { name: 'Close' }).click();

  const savedAudio = async () => (JSON.parse(await readFile(join(folder, 'project.json'), 'utf8')) as { audio: Record<string, { path: string }> }).audio;
  await expect.poll(async () => Object.keys(await savedAudio()).sort()).toEqual(['instrumental', 'original']);
  expect((await savedAudio())['instrumental']!.path).toBe('stems/instrumental.mp3');
  await app.close();
});

test('file dialogs open in the folder the last one picked from, also after a restart', async () => {
  const [projects, songs, userData] = await Promise.all([tempDir(), tempDir(), tempDir()]);
  const song = join(songs, 'tone.mp3');
  makeTone(song, 5);
  const first = await launch({ LYRA_USER_DATA: userData });
  await stubDialogs(first.app, { save: join(projects, 'One.lyra'), open: song });
  await first.page.getByRole('button', { name: 'New project…' }).click();
  await first.page.getByRole('button', { name: 'Import song…' }).click();
  await expect(first.page.getByTestId('song-info')).toBeVisible();
  await first.page.getByTestId('stem-vocals').getByRole('button', { name: 'Add…' }).click();
  await expect(first.page.getByTestId('stem-vocals')).toContainText('tone.mp3');
  expect(await dialogDefaults(first.app)).toEqual(['Untitled.lyra', undefined, songs]);
  await first.app.close();

  const second = await launch({ LYRA_USER_DATA: userData });
  await stubDialogs(second.app, { save: join(projects, 'Two.lyra'), open: song });
  await second.page.getByRole('button', { name: 'New project…' }).click();
  await second.page.getByRole('button', { name: 'Import song…' }).click();
  await expect(second.page.getByTestId('song-info')).toBeVisible();
  expect(await dialogDefaults(second.app)).toEqual([join(projects, 'Untitled.lyra'), songs]);
  await second.app.close();
});
