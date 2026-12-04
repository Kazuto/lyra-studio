import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import type { AlignRequest } from '../src/shared/ipc-contract';
import { ffmpegBin, launch, savedSyllables, setupProject, stubDialogs, tempDir } from './app';

const TINY = join(__dirname, '../../../packages/ml/test/fixtures/tiny-ctc');
const MODEL_URL = 'https://huggingface.co/lyra-test/tiny-ctc/resolve/main';

/** Serves the tiny test model (its letters follow loudness) and writes a registry entry for it. */
async function serveTinyModel(dir: string): Promise<{ server: Server; env: Record<string, string> }> {
  const files = await Promise.all(['model.onnx', 'vocab.json'].map(async (name) => ({ name, bytes: await readFile(join(TINY, name)) })));
  const server = createServer((req, res) => {
    const file = files.find((f) => req.url === `/lyra-test/tiny-ctc/resolve/main/${f.name}`);
    if (file) res.writeHead(200, { 'content-length': file.bytes.byteLength }).end(file.bytes);
    else res.writeHead(404).end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const registry = join(dir, 'models.json');
  await writeFile(
    registry,
    JSON.stringify([
      {
        id: 'tiny-test',
        name: 'Tiny test model',
        languages: ['en'],
        license: 'GPL-3.0-or-later',
        source: 'packages/ml/test/fixtures/tiny-ctc',
        files: files.map((f) => ({
          name: f.name,
          url: `${MODEL_URL}/${f.name}`,
          sha256: createHash('sha256').update(f.bytes).digest('hex'),
          bytes: f.bytes.byteLength,
        })),
        onsetOffsetMs: 0,
        lineTailMs: 200,
      },
    ]),
  );
  return {
    server,
    env: {
      LYRA_TEST_MODELS: registry,
      LYRA_MODELS_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      LYRA_MODELS_DIR: join(dir, 'models'),
      LYRA_ML_PROVIDER: 'cpu',
    },
  };
}

/** Silence with 0.6 s tone bursts starting at each of `starts` (seconds). */
function makeBursts(path: string, starts: number[], seconds: number): void {
  const loud = starts.map((t) => `between(t,${t},${t + 0.6})`).join('+');
  execFileSync(ffmpegBin('ffmpeg'), [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `aevalsrc='(${loud})*0.5*sin(2*PI*700*t)':s=44100:d=${seconds}`,
    '-ac', '2', '-c:a', 'pcm_s16le', path,
  ]);
}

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
  const tiny = () => page.evaluate(async () => (await window.lyra.ml.models()).find((m) => m.id === 'tiny-test'));
  expect(await tiny()).toMatchObject({ installed: false });
  const notDownloaded = await page.evaluate((r) => window.lyra.ml.align(r).catch((e: Error) => e.message), request);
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
  expect(first.phases).toEqual(expect.arrayContaining(['decoding', 'loading-model', 'emissions', 'aligning']));
  expect((await readdir(join(folder, 'cache/align'))).filter((n) => /\.(f32|em|em\.json)$/.test(n))).toHaveLength(3);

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
  const { app, page } = await launch(env);
  const song = join(dir, 'bursts.wav');
  makeBursts(song, [1, 2, 3, 4], 6);
  const folder = join(dir, 'Song.lyra');

  await stubDialogs(app, { save: folder, open: song });
  await page.getByRole('button', { name: 'New project…' }).click();
  await page.getByRole('button', { name: 'Import song…' }).click();
  await expect(page.getByTestId('song-info')).toBeVisible();
  await page.getByTestId('stem-vocals').getByRole('button', { name: 'Add…' }).click();
  await expect(page.getByTestId('stem-vocals')).toContainText('bursts.wav');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByLabel('Lyrics').fill('la la\nla la');
  await page.getByRole('button', { name: 'Next' }).click();
  await page.getByRole('button', { name: 'Next' }).click();

  await expect(page.getByRole('combobox', { name: /^Listen to/ })).toHaveValue('vocals');
  await page.getByRole('combobox', { name: /^Model/ }).selectOption('tiny-test');
  await page.getByRole('button', { name: 'Download model' }).click();
  await page.getByRole('button', { name: 'Time automatically' }).click();
  await expect(page.getByTestId('auto-time-summary')).toContainText('4 syllables timed');
  await page.getByRole('button', { name: 'Start timing' }).click();

  const starts = async () => (await savedSyllables(folder)).map((s) => s.start);
  const near = (expected: (number | null)[]) => (actual: (number | null)[]) =>
    actual.length === expected.length && actual.every((t, i) => (t === null ? expected[i] === null : Math.abs(t - expected[i]!) <= 40));
  await expect.poll(async () => near([1000, 2000, 3000, 4000])(await starts())).toBe(true);
  const timed = await savedSyllables(folder);

  // Clear the first syllable of line 2, then re-time line 2 between line 1 and the end of the song.
  await page.locator('.syl').nth(2).click();
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await starts())[2]).toBeNull();
  await page.getByRole('button', { name: 'Auto-time…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Automatic timing' });
  await expect(dialog.getByTestId('auto-time-range')).toContainText(`Times 2 syllables between 0:0${(timed[1]!.end! / 1000).toFixed(3)}`);
  await dialog.getByRole('button', { name: 'Time automatically' }).click();
  await expect(dialog.getByTestId('auto-time-summary')).toContainText('2 syllables timed');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect.poll(async () => near([1000, 2000, 3000, 4000])(await starts())).toBe(true);
  expect((await savedSyllables(folder)).slice(0, 2)).toEqual(timed.slice(0, 2));

  await expect(page.getByRole('button', { name: 'Undo' })).toHaveAttribute('title', 'Automatic timing');
  await page.keyboard.press('Control+z');
  await expect.poll(starts).toEqual([timed[0]!.start, timed[1]!.start, null, timed[3]!.start]);
  await expect(page.getByRole('button', { name: 'Undo' })).not.toHaveAttribute('title', 'Automatic timing');

  await app.close();
  server.close();
});
