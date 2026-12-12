import { expect, test } from '@playwright/test';
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { AlignRequest } from '../src/shared/ipc-contract';
import { choose, launch, newProject, savedSyllables, setupProject, tempDir } from './app';
import { makeBursts, serveTinyModel } from './models';

test('ml: the worker starts and loads onnxruntime', async () => {
  const { app, page } = await launch();
  const status = await page.evaluate(() => window.lyra.ml.status());

  expect(status.ortVersion).toMatch(/^\d+\.\d+\.\d+/);
  await app.close();
});

test('ml: downloads a model, times syllables to the audio, reuses the emissions, cancels', async () => {
  test.setTimeout(60_000);
  const dir = await tempDir();
  const { server, env } = await serveTinyModel(dir);
  const launched = await launch(env);
  const { page } = launched;
  const song = join(dir, 'bursts.wav');

  makeBursts(song, [1, 2], 4);
  const folder = await setupProject(launched, { dir, song, lyrics: 'la la' });

  const request: AlignRequest = {
    modelId: 'tiny-test',
    mediaPath: 'media/bursts.wav',
    segments: [
      {
        fromMs: 0,
        toMs: 4000,
        continuesLine: false,
        units: [
          { id: 'a', text: 'la', wordStart: true, lineStart: true },
          { id: 'b', text: 'la', wordStart: true, lineStart: false },
        ],
      },
    ],
  };
  const tiny = () =>
    page.evaluate(async () => (await window.lyra.ml.models()).find((m) => m.id === 'tiny-test'));

  expect(await tiny()).toMatchObject({ installed: false });
  const notDownloaded = await page.evaluate(
    (r) => window.lyra.ml.align(r).catch((e: Error) => e.message),
    request,
  );

  expect(notDownloaded).toContain('is not downloaded');

  expect(await page.evaluate(() => window.lyra.ml.download('tiny-test'))).toEqual({ ok: true });
  expect(await tiny()).toMatchObject({ installed: true });

  const align = () =>
    page.evaluate(async (r) => {
      const phases = new Set<string>();

      window.lyra.ml.onAlignProgress((p) => phases.add(p.phase));

      return { result: await window.lyra.ml.align(r), phases: [...phases] };
    }, request);
  const first = await align();

  if (!first.result.ok) throw new Error(first.result.error);

  const [a, b] = first.result.segments;

  if (!a?.ok || b) throw new Error(`unexpected segments: ${JSON.stringify(first.result.segments)}`);

  expect(Math.abs(a.timings[0]!.start - 1000)).toBeLessThanOrEqual(40);
  expect(Math.abs(a.timings[1]!.start - 2000)).toBeLessThanOrEqual(40);
  expect(a.timings[0]!.end).toBe(a.timings[1]!.start);
  expect(first.phases).toEqual(
    expect.arrayContaining(['decoding', 'loading-model', 'emissions', 'aligning']),
  );
  expect(
    (await readdir(join(folder, 'cache/align'))).filter((n) => /\.(f32|em|em\.json)$/.test(n)),
  ).toHaveLength(3);

  const second = await align();

  expect(second.result).toEqual(first.result);
  expect(second.phases).not.toContain('emissions');
  expect(second.phases).not.toContain('loading-model');

  const cancelled = await page.evaluate(async (r) => {
    const job = window.lyra.ml.align(r);

    await window.lyra.ml.cancelAlign();

    return job;
  }, request);

  expect(cancelled).toMatchObject({ ok: false, cancelled: true });
  expect((await align()).result).toEqual(first.result);

  await launched.app.close();
  server.close();
});

test('ml: the wizard times the song; the workspace re-times a line between its neighbours, undone in one step', async () => {
  test.setTimeout(60_000);
  const dir = await tempDir();
  const { server, env } = await serveTinyModel(dir);
  const launched = await launch(env);
  const { app, page } = launched;
  const song = join(dir, 'bursts.wav');

  makeBursts(song, [1, 2, 3, 4], 6);

  const folder = await newProject(launched, { dir, name: 'Song', song });

  await page.getByTestId('stem-vocals').getByRole('button', { name: 'Add…' }).click();
  await expect(page.getByTestId('stem-vocals')).toContainText('bursts.wav');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('Lyrics').fill('la la\nla la');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('combobox', { name: 'Listen to' })).toHaveText('Vocal stem');
  await choose(page, page.getByRole('combobox', { name: 'Model' }), /^Tiny test model/);
  await page.getByRole('button', { name: 'Download model' }).click();
  await page.getByRole('button', { name: 'Time automatically' }).click();
  await expect(page.getByTestId('draft-summary')).toContainText('4 syllables placed');
  await page.getByRole('button', { name: 'Open in editor' }).click();

  const starts = async () => (await savedSyllables(folder)).map((s) => s.start);
  const near = (expected: (number | null)[]) => (actual: (number | null)[]) =>
    actual.length === expected.length &&
    actual.every((t, i) => (t === null ? expected[i] === null : Math.abs(t - expected[i]!) <= 40));

  await expect.poll(async () => near([1000, 2000, 3000, 4000])(await starts())).toBe(true);
  const timed = await savedSyllables(folder);

  // Clear the first syllable of line 2, then re-time line 2 between line 1 and the end of the song.
  await page.locator('.syl').nth(2).click();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await starts())[2]).toBeNull();
  await page.getByRole('button', { name: 'Auto-time lines…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Automatic timing' });

  await expect(dialog.getByTestId('auto-time-range')).toContainText(
    `Times 2 syllables between 0:0${(timed[1]!.end! / 1000).toFixed(3)}`,
  );
  await dialog.getByRole('button', { name: 'Time automatically' }).click();
  await expect(dialog.getByTestId('auto-time-summary')).toContainText('2 syllables timed');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect.poll(async () => near([1000, 2000, 3000, 4000])(await starts())).toBe(true);
  expect((await savedSyllables(folder)).slice(0, 2)).toEqual(timed.slice(0, 2));

  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', 'Undo Automatic timing');
  await page.keyboard.press('Control+z');
  await expect.poll(starts).toEqual([timed[0]!.start, timed[1]!.start, null, timed[3]!.start]);
  await expect(page.getByRole('button', { name: 'Undo' })).not.toHaveAttribute(
    'title',
    'Undo Automatic timing',
  );

  await app.close();
  server.close();
});
