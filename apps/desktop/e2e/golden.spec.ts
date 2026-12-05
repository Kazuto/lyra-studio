// Golden frames of the export renderer at 1280×720. Baselines are per platform (Playwright appends
// it to the file name); after an intended visual change, refresh them with
//   pnpm test:e2e golden --update-snapshots
import { expect, test } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { launch, retimeAndReopen, setupProject, tempDir, type Timing } from './app';
import './test-api';

const LYRICS = ['Hello world', 'sing along with me', 'here we go again', 'la la la'].join('\n');
const LINE_STARTS = [3000, 4800, 9000, 11400];
// 400 ms per syllable. Two lines per page: page 1 shows from 0.5 s (2.5 s lead-in), page 2 after it.
const timing: Timing = (line, k) => [LINE_STARTS[line]! + k * 400, LINE_STARTS[line]! + (k + 1) * 400];

const FRAMES: [name: string, ms: number][] = [
  ['before-page', 300],
  ['page-shown', 1000],
  ['mid-syllable', 3600], // halfway through "lo"
  ['gap', 4500], // line 1 sung, line 2 not started
  ['line-end', 6800], // line 2 just finished
  ['after-page-swap', 9200], // page 2, halfway through "here"
];

test('golden frames of the classic paged wipe', async () => {
  const dir = await tempDir();
  // Fixed fontconfig: text rasterizes the same whatever the machine's font settings are.
  const env = { FONTCONFIG_FILE: join(__dirname, 'fixtures/fonts.conf') };
  const first = await launch(env);
  const folder = await setupProject(first, { dir, seconds: 14, lyrics: LYRICS });
  const { app, page } = await retimeAndReopen(first, folder, timing, env);

  const stills = await page.evaluate((times) => window.__lyraTest.renderStills(times, 1280, 720), FRAMES.map(([, ms]) => ms));

  stills.forEach((dataUrl, i) => {
    const png = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');

    // Solid fills render identically everywhere and anti-aliased edge pixels are ignored by the
    // comparison, so the per-pixel threshold can be strict: an 8/255 shift of the sung color fails.
    expect.soft(png).toMatchSnapshot(`${FRAMES[i]![0]}.png`, { maxDiffPixelRatio: 0.001, threshold: 0.01 });
  });

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
