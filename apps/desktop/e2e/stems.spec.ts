import { expect, test } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { dialogDefaults, launch, makeTone, stubDialogs, tempDir } from './app';

test('stems: added in the wizard without touching the song, warned about, used by export, removable', async () => {
  const dir = await tempDir();
  const [song, vocals, instrumental] = ['tone.mp3', 'vocals.mp3', 'instrumental.mp3'].map((n) => join(dir, n)) as [string, string, string];

  makeTone(song, 10);
  makeTone(vocals, 10);
  makeTone(instrumental, 13);
  const { app, page, projects } = await launch();
  // Untitled, so it keeps the name it starts with.
  const folder = join(projects, 'Untitled.lyra');

  await stubDialogs(app, { open: song });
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

  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Lyrics').fill('one two');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Open in editor' }).click();
  await expect(page.getByRole('button', { name: 'Play' })).toBeEnabled();

  await page.getByRole('button', { name: 'Export MP4' }).click();
  await expect(page.getByRole('radiogroup', { name: 'Audio' }).getByRole('radio', { name: 'Instrumental', exact: true })).toBeChecked();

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

  await stubDialogs(first.app, { open: song, folder: projects });
  await first.page.getByRole('button', { name: 'New project…' }).click();
  await first.page.getByRole('button', { name: 'Save to' }).click();
  await expect(first.page.getByRole('button', { name: 'Save to' })).toContainText(basename(projects));
  await first.page.getByRole('button', { name: 'Import song…' }).click();
  await expect(first.page.getByTestId('song-info')).toBeVisible();
  await first.page.getByTestId('stem-vocals').getByRole('button', { name: 'Add…' }).click();
  await expect(first.page.getByTestId('stem-vocals')).toContainText('tone.mp3');
  expect(await dialogDefaults(first.app)).toEqual([first.projects, undefined, songs]);
  await first.app.close();

  // New projects start in the folder chosen last.
  const second = await launch({ LYRA_USER_DATA: userData });

  await stubDialogs(second.app, { open: song });
  await second.page.getByRole('button', { name: 'New project…' }).click();
  await expect(second.page.getByRole('button', { name: 'Save to' })).toContainText(basename(projects));
  await second.page.getByRole('button', { name: 'Import song…' }).click();
  await expect(second.page.getByTestId('song-info')).toBeVisible();
  expect(await dialogDefaults(second.app)).toEqual([songs]);
  await second.app.close();
  expect((await readdir(projects)).sort()).toEqual(['Untitled 2.lyra', 'Untitled.lyra']);
});
