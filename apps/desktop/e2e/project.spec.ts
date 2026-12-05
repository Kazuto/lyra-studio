import { expect, test } from '@playwright/test';
import { readdir, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { launch, makeTone, stubDialogs, tempDir } from './app';

async function setTitle(page: import('@playwright/test').Page, title: string): Promise<void> {
  const input = page.getByLabel('Title');

  await input.fill(title);
  await input.press('Tab'); // fires `change`
}

test('create → edit → close → reopen keeps every byte', async () => {
  const first = await launch();

  await first.page.getByRole('button', { name: 'New project…' }).click();
  await expect(first.page.getByLabel('Title')).toHaveValue('');
  await setTitle(first.page, 'Autosaved');
  await expect(first.page.locator('.save-state')).toHaveText('Saved', { timeout: 5000 });
  const untitled = join(first.projects, 'Untitled.lyra');

  expect(JSON.parse(await readFile(join(untitled, 'project.json'), 'utf8')).meta.title).toBe('Autosaved');

  // An edit right before closing is flushed by the before-close handshake, not the debounce; the
  // new project's folder is named after it then, as leaving the wizard's step would.
  await setTitle(first.page, 'Flushed on close');
  await first.app.close();
  const folder = join(first.projects, 'Flushed on close.lyra');

  expect(await readdir(first.projects)).toEqual(['Flushed on close.lyra']);
  const saved = await readFile(join(folder, 'project.json'), 'utf8');

  expect(JSON.parse(saved).meta.title).toBe('Flushed on close');

  const second = await launch();

  await stubDialogs(second.app, { open: folder });
  await second.page.getByRole('button', { name: 'Open project…' }).click();
  await expect(second.page.getByLabel('Title')).toHaveValue('Flushed on close');
  await second.app.close();
  expect(await readFile(join(folder, 'project.json'), 'utf8')).toBe(saved);
  await rm(first.projects, { recursive: true, force: true });
});

test('import decodes a 3.5 minute song quickly; cache/ regenerates; lyra-media is scoped', async () => {
  const dir = await tempDir();
  const song = join(dir, 'long tone.mp3');

  makeTone(song, 210);

  const { app, page, projects } = await launch();

  await stubDialogs(app, { open: song });
  await page.getByRole('button', { name: 'New project…' }).click();

  const started = Date.now();

  await page.getByRole('button', { name: 'Import song…' }).click();
  await expect(page.getByTestId('song-info')).toHaveText('long_tone.mp3 · 3:30', { timeout: 15_000 });
  const elapsed = Date.now() - started;

  console.log(`import + decode of 3.5 min: ${elapsed} ms`);
  expect(elapsed).toBeLessThan(3000);

  const folder = join(projects, 'Untitled.lyra');
  const cached = await readdir(join(folder, 'cache'));

  expect(cached.filter((f) => f.endsWith('.pcm') || f.endsWith('.peaks'))).toHaveLength(2);

  // Range requests on the decoded PCM, from the renderer.
  const probe = await page.evaluate(async () => {
    const loaded = await window.lyra.audio.load('media/long_tone.mp3');
    const part = await fetch(loaded.pcmUrl, { headers: { Range: 'bytes=8-23' } });
    const peaks = await fetch(loaded.peaksUrl);
    const other = loaded.pcmUrl.replace(/^lyra-media:\/\/[0-9a-f]+/, 'lyra-media://0000');
    const escape = loaded.pcmUrl.replace(/cache\/.*$/, '..%2F..%2Fetc%2Fpasswd');

    return {
      status: part.status,
      contentRange: part.headers.get('Content-Range'),
      bytes: (await part.arrayBuffer()).byteLength,
      peaksBytes: (await peaks.arrayBuffer()).byteLength,
      otherStatus: await fetch(other).then((r) => r.status, () => -1),
      escapeStatus: await fetch(escape).then((r) => r.status, () => -1),
    };
  });

  expect(probe).toEqual({
    status: 206,
    contentRange: `bytes 8-23/${10_080_000 * 8}`,
    bytes: 16,
    peaksBytes: (10_080_000 / 64) * 4,
    otherStatus: 404,
    escapeStatus: 403,
  });

  // A deleted cache/ regenerates on the next load.
  await rm(join(folder, 'cache'), { recursive: true });
  const reloaded = await page.evaluate(() => window.lyra.audio.load('media/long_tone.mp3').then((a) => a.frames));

  expect(reloaded).toBe(10_080_000);
  expect((await readdir(join(folder, 'cache'))).length).toBe(2);

  await app.close();
  await Promise.all([dir, projects].map((d) => rm(d, { recursive: true, force: true })));
});
