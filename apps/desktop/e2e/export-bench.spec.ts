// Export throughput for a 3.5 minute song with lyrics wiping almost all the time (the worst case for
// frame reuse). Opt-in, since it takes a while: LYRA_BENCH=1 pnpm test:e2e export-bench
// LYRA_BENCH_RESOLUTION (720p, 1080p, 1440p, 2160p), LYRA_BENCH_CODEC (h264, h265, av1) and
// LYRA_BENCH_BACKGROUND=image measure other settings; only 1080p30 H.264 on a color is held to 2× real
// time. LYRA_BENCH_SECONDS shortens the song.
import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { CODEC_NAMES, EXPORT_RESOLUTIONS, type ExportCodec, type ExportResolution } from '../src/shared/export-job';
import { ffmpegBin, launch, retimeAndReopen, setupProject, stubDialogs, tempDir } from './app';
import './test-api';

const SECONDS = Number(process.env['LYRA_BENCH_SECONDS'] ?? 210);
const RESOLUTION = (process.env['LYRA_BENCH_RESOLUTION'] ?? '1080p') as ExportResolution;
const CODEC = (process.env['LYRA_BENCH_CODEC'] ?? 'h264') as ExportCodec;
const IMAGE = process.env['LYRA_BENCH_BACKGROUND'] === 'image';

test('export bench: direct pipe to ffmpeg at 1080p30 is at least 2× real time', async () => {
  test.skip(!process.env['LYRA_BENCH'], 'set LYRA_BENCH=1 to run');
  test.setTimeout(1_800_000);
  const { width, height, label: resolution } = EXPORT_RESOLUTIONS[RESOLUTION];
  const label = `${resolution} ${CODEC_NAMES[CODEC]}`;

  const dir = await tempDir();
  // 64 lines × 8 syllables at 400 ms ≈ 205 s of continuous wiping.
  const lyrics = Array.from({ length: 64 }, (_, i) => `line ${i} sing a long and wonderful song`).join('\n');
  const first = await launch();
  const folder = await setupProject(first, { dir, seconds: SECONDS, lyrics });
  const { app, page } = await retimeAndReopen(first, folder, 400);

  if (IMAGE) {
    // A busy full HD picture, as photos are.
    const image = join(dir, 'photo.png');

    execFileSync(ffmpegBin('ffmpeg'), ['-nostdin', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080', '-frames:v', '1', image]);
    await stubDialogs(app, { open: image });
    await page.keyboard.press('2');
    await page.getByRole('radio', { name: 'Image' }).check();
    await page.getByRole('button', { name: 'Choose an image…' }).click();
    await expect(page.getByText('1920 × 1080')).toBeVisible();
  }

  const readback = await page.evaluate(([w, h, s]) => window.__lyraTest.renderBench(w, h, 30, s), [width, height, SECONDS] as const);

  console.log(`${label}${IMAGE ? ' on a picture' : ''}, render + readback only: ${readback.fps.toFixed(1)} fps (${readback.drawn}/${readback.frames} frames drawn)`);

  await stubDialogs(app, { save: join(dir, 'bench.mp4') });
  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page.getByRole('radiogroup', { name: 'Resolution' }).getByRole('radio', { name: resolution, exact: true }).check();
  await page.getByRole('radiogroup', { name: 'Codec' }).getByRole('radio', { name: CODEC_NAMES[CODEC] }).check();
  const started = Date.now();

  await page.getByRole('button', { name: 'Export…' }).click();
  await expect(page.getByTestId('queue-done')).toBeVisible({ timeout: 1_700_000 });
  const seconds = (Date.now() - started) / 1000;
  const speed = SECONDS / seconds;

  console.log(`${label}${IMAGE ? ' on a picture' : ''}, direct pipe export: ${seconds.toFixed(1)} s for ${SECONDS} s → ${speed.toFixed(2)}× real time, ${((SECONDS * 30) / seconds).toFixed(1)} fps`);

  if (RESOLUTION === '1080p' && CODEC === 'h264' && !IMAGE) expect(speed).toBeGreaterThanOrEqual(2);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
