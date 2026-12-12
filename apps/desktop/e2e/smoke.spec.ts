// The packaged app's smoke test: CI runs it against each OS's unpacked build (LYRA_APP_EXECUTABLE), and with
// the other specs against the development build. Each step needs a part packaging could break: the version,
// the bundled ffmpeg, the Rubber Band wasm in the asar, onnxruntime from app.asar.unpacked, and the export.
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ffmpegBin, launch, retimeAndReopen, setupProject, stubDialogs, tempDir } from './app';
import { makeBursts, serveTinyModel } from './models';

const positionMs = async (page: Page) => {
  const m = /(\d+):(\d+)\.(\d+)/.exec((await page.getByTestId('position').textContent()) ?? '');

  return m ? Number(m[1]) * 60_000 + Number(m[2]) * 1000 + Number(m[3]) : NaN;
};

test('smoke: version, a project, automatic timing, playback at 50 % and a 720p export', async () => {
  test.setTimeout(180_000);
  const dir = await tempDir();
  const { server, env: modelEnv } = await serveTinyModel(dir);
  // Under test-results, which CI keeps when the test fails, with the app's log in logs/main.log.
  const env = { ...modelEnv, LYRA_USER_DATA: test.info().outputPath('user-data') };
  const first = await launch(env);
  const version = await first.app.evaluate(({ app }) => app.getVersion());

  // CI's release builds take the version from the tag.
  if (process.env['LYRA_EXPECT_VERSION']) expect(version).toBe(process.env['LYRA_EXPECT_VERSION']);

  await first.page.getByRole('button', { name: 'Menu' }).click();
  await first.page.getByRole('menuitem', { name: 'About Lyra Studio' }).click();
  await expect(first.page.getByTestId('about-version')).toContainText(`Version ${version}`);
  await first.page.keyboard.press('Escape');

  // The song goes through the bundled ffprobe and ffmpeg.
  const song = join(dir, 'bursts.wav');

  makeBursts(song, [1, 2], 5);
  const folder = await setupProject(first, { dir, song, lyrics: 'la la' });

  // onnxruntime-node loads in the ML worker and times the two bursts.
  const status = await first.page.evaluate(() => window.lyra.ml.status());

  expect(status.ortVersion).toMatch(/^\d+\.\d+\.\d+/);
  expect(await first.page.evaluate(() => window.lyra.ml.download('tiny-test'))).toEqual({ ok: true });

  const aligned = await first.page.evaluate(() =>
    window.lyra.ml.align({
      modelId: 'tiny-test',
      mediaPath: 'media/bursts.wav',
      segments: [
        {
          fromMs: 0,
          toMs: 5000,
          continuesLine: false,
          units: [
            { id: 'a', text: 'la', wordStart: true, lineStart: true },
            { id: 'b', text: 'la', wordStart: true, lineStart: false },
          ],
        },
      ],
    }),
  );

  if (!aligned.ok || !aligned.segments[0]?.ok)
    throw new Error(`automatic timing failed: ${JSON.stringify(aligned)}`);

  expect(Math.abs(aligned.segments[0].timings[0]!.start - 1000)).toBeLessThanOrEqual(40);

  const { app, page } = await retimeAndReopen(first, folder, 300, env);

  // Half speed runs through the Rubber Band worklet; the clock must move at about half rate.
  await page
    .getByRole('radiogroup', { name: 'Speed' })
    .getByRole('radio', { name: '0.5×', exact: true })
    .check();
  await page.locator('body').press('Space');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();

  const before = await positionMs(page);

  await page.waitForTimeout(1000);
  const advanced = (await positionMs(page)) - before;

  await page.locator('body').press('Space');
  console.log(`advanced ${advanced} ms in 1 s at 50 %`);
  expect(advanced).toBeGreaterThan(300);
  expect(advanced).toBeLessThan(700);

  // A 720p export through the bundled ffmpeg.
  const video = join(dir, 'Smoke.mp4');

  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page
    .getByRole('radiogroup', { name: 'Resolution' })
    .getByRole('radio', { name: '720p', exact: true })
    .check();
  await page.getByRole('radiogroup', { name: 'Quality' }).getByRole('radio', { name: 'Small' }).check();
  await stubDialogs(app, { save: video });
  await page.getByRole('button', { name: 'Export…' }).click();
  await expect(page.getByTestId('queue-item').first().getByTestId('queue-done')).toBeVisible({
    timeout: 120_000,
  });

  const probe = execFileSync(ffmpegBin('ffprobe'), [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height:format=duration',
    '-of',
    'json',
    video,
  ]).toString();
  const { streams, format } = JSON.parse(probe) as {
    streams: { width: number; height: number }[];
    format: { duration: string };
  };

  expect(streams[0]).toEqual({ width: 1280, height: 720 });
  expect(Number(format.duration)).toBeCloseTo(5, 0);

  await app.close();
  server.close();
});
