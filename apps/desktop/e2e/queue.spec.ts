import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { cp, readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ffmpegBin, launch, retimeAndReopen, setupProject, stubDialogs, tempDir } from './app';

const videoSize = (file: string) =>
  execFileSync(ffmpegBin('ffprobe'), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file])
    .toString()
    .trim();

/** Closes the editor window the way its close button does. */
const closeWindow = (app: Parameters<typeof stubDialogs>[0]) =>
  app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((w) => w.isVisible())?.close());

const queueDialog = (page: Page) => page.getByRole('dialog', { name: 'Render queue' });

test('render queue: one project from the Render tab, another from its folder, rendered in turn', async () => {
  test.setTimeout(180_000);
  const [dir, videos] = await Promise.all([tempDir(), tempDir()]);
  const first = await launch();
  const mira = await setupProject(first, { dir, name: 'Mira', seconds: 4, lyrics: 'one two' });
  const { app, page } = await retimeAndReopen(first, mira, 300);
  // A second project, not open anywhere.
  const theo = join(dir, 'Theo.lyra');

  await cp(mira, theo, { recursive: true });

  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page.getByRole('radiogroup', { name: 'Resolution' }).getByRole('radio', { name: '720p', exact: true }).check();
  await page.getByRole('radiogroup', { name: 'Quality' }).getByRole('radio', { name: 'Small' }).check();
  await stubDialogs(app, { save: join(videos, 'Mira.mp4') });
  await page.getByRole('button', { name: 'Export…' }).click();

  await page.getByTestId('queue-button').click();
  const dialog = queueDialog(page);

  await stubDialogs(app, { projects: [theo, join(dir, 'missing.lyra')], folder: videos });
  await dialog.getByRole('button', { name: 'Add projects…' }).click();
  await expect(dialog.getByTestId('queue-added')).toContainText('Added 1 project.');
  await expect(dialog.getByTestId('queue-added')).toContainText('Skipped missing: The project wasn’t found');

  const items = dialog.getByTestId('queue-item');

  await expect(items).toHaveCount(2);
  await expect(items.nth(1)).toContainText('Theo');
  await expect(items.nth(1)).toContainText('Theo.mp4');
  await expect(items.nth(1)).toContainText('720p · 30 fps · Small');
  await expect(items.nth(0).getByTestId('queue-done')).toBeVisible({ timeout: 60_000 });
  await expect(items.nth(1).getByTestId('queue-done')).toBeVisible({ timeout: 60_000 });
  await expect(dialog.getByTestId('queue-summary')).toHaveText('All done');
  expect((await readdir(videos)).sort()).toEqual(['Mira.mp4', 'Theo.mp4']);
  expect([videoSize(join(videos, 'Mira.mp4')), videoSize(join(videos, 'Theo.mp4'))]).toEqual(['1280,720', '1280,720']);

  await dialog.getByRole('button', { name: 'Close' }).click();
  await app.close();
  await rm(dir, { recursive: true, force: true });
  await rm(videos, { recursive: true, force: true });
});

test('render queue: closing while it renders asks; quitting keeps the renders for next time, paused', async () => {
  test.setTimeout(180_000);
  const [dir, videos, userData] = await Promise.all([tempDir(), tempDir(), tempDir()]);
  const env = { LYRA_USER_DATA: userData };
  const first = await launch(env);
  const folder = await setupProject(first, { dir, name: 'Mira', seconds: 240, lyrics: 'one two' });
  const { app, page } = await retimeAndReopen(first, folder, 300, env);

  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page.getByRole('radiogroup', { name: 'Frame rate' }).getByRole('radio', { name: '60', exact: true }).check();

  for (const name of ['long.mp4', 'next.mp4']) {
    await stubDialogs(app, { save: join(videos, name) });
    await page.getByRole('button', { name: /^(Export|Add to queue)…$/ }).click();
  }

  const items = page.getByTestId('queue-item');

  await expect(items.nth(0).getByTestId('queue-progress')).toContainText('real time', { timeout: 30_000 });
  await expect(page.getByTestId('queue-button')).toHaveAttribute('title', /^Rendering \d+ % · 1 waiting$/);

  // Keep rendering: the window stays.
  await stubDialogs(app, { message: 0 });
  await closeWindow(app);
  await expect(page.getByTestId('queue-summary')).toHaveText('Rendering · 1 waiting');
  await expect(items.nth(0)).toHaveAttribute('data-state', 'rendering');

  // Quit: the app goes, the render stops and nothing half-written stays behind.
  const exited = new Promise((resolve) => app.process().once('exit', resolve));

  await stubDialogs(app, { message: 1 });
  await closeWindow(app);
  await exited;
  expect(await readdir(videos)).toEqual([]);
  const saved = JSON.parse(await readFile(join(userData, 'render-queue.json'), 'utf8')) as { items: { state: string }[] };

  expect(saved.items.map((item) => item.state)).toEqual(['waiting', 'waiting']);

  // Next time both wait, paused, until Start.
  const again = await launch(env);

  await expect(again.page.getByTestId('queue-button')).toHaveAttribute('title', '2 waiting · paused');
  await expect(again.page.getByTestId('queue-button')).toHaveText('2');
  await again.page.getByTestId('queue-button').click();
  const dialog = queueDialog(again.page);

  await expect(dialog.getByTestId('queue-summary')).toHaveText('Paused · 2 waiting');
  await expect(dialog.getByTestId('queue-item').nth(0)).toContainText('long.mp4');

  // The second can go first.
  await dialog.getByTestId('queue-item').nth(1).getByRole('button', { name: 'Move up' }).click();
  await expect(dialog.getByTestId('queue-item').nth(0)).toContainText('next.mp4');
  await dialog.getByRole('button', { name: 'Start' }).click();
  await expect(dialog.getByTestId('queue-item').nth(0)).toHaveAttribute('data-state', 'rendering');
  await expect(dialog.getByTestId('queue-item').nth(1)).toHaveAttribute('data-state', 'waiting');

  // Stop it all before closing.
  await dialog.getByRole('button', { name: 'Pause after this one' }).click();
  await dialog.getByTestId('queue-item').nth(0).getByRole('button', { name: 'Cancel' }).click();
  await expect(dialog.getByTestId('queue-item').nth(0)).toHaveAttribute('data-state', 'cancelled');
  await expect(dialog.getByTestId('queue-item').nth(1)).toHaveAttribute('data-state', 'waiting');
  await again.app.close();
  await rm(dir, { recursive: true, force: true });
  await rm(videos, { recursive: true, force: true });
});
