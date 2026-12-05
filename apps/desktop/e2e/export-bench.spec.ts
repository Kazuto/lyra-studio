// Export throughput at 1080p30 for a 3.5 minute song with lyrics wiping almost all the time (the
// worst case for frame reuse). Opt-in, since it takes a while: LYRA_BENCH=1 pnpm test:e2e export-bench
import { expect, test } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { launch, retimeAndReopen, setupProject, stubDialogs, tempDir } from './app';
import './test-api';

const SECONDS = 210;

test('export bench: direct pipe to ffmpeg at 1080p30 is at least 2× real time', async () => {
  test.skip(!process.env['LYRA_BENCH'], 'set LYRA_BENCH=1 to run');
  test.setTimeout(600_000);
  const dir = await tempDir();
  // 64 lines × 8 syllables at 400 ms ≈ 205 s of continuous wiping.
  const lyrics = Array.from({ length: 64 }, (_, i) => `line ${i} sing a long and wonderful song`).join('\n');
  const first = await launch();
  const folder = await setupProject(first, { dir, seconds: SECONDS, lyrics });
  const { app, page } = await retimeAndReopen(first, folder, 400);

  const readback = await page.evaluate((s) => window.__lyraTest.renderBench(1920, 1080, 30, s), SECONDS);

  console.log(`render + readback only: ${readback.fps.toFixed(1)} fps (${readback.drawn}/${readback.frames} frames drawn)`);

  await stubDialogs(app, { save: join(dir, 'bench.mp4') });
  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page.getByRole('button', { name: 'Export…' }).click();
  const done = page.getByTestId('export-done');

  await expect(done).toBeVisible({ timeout: 540_000 });
  const seconds = Number(/in ([\d.]+) s/.exec((await done.textContent()) ?? '')![1]);
  const speed = SECONDS / seconds;

  console.log(`direct pipe export: ${seconds.toFixed(1)} s for ${SECONDS} s → ${speed.toFixed(2)}× real time, ${((SECONDS * 30) / seconds).toFixed(1)} fps`);
  expect(speed).toBeGreaterThanOrEqual(2);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
