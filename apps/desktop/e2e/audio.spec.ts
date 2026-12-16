import { expect, test } from '@playwright/test';
import { launch } from './app';

import './test-api';

// The click track played through the real player worklet (offline, no speakers): every click in the
// output must map back to its true song time through the player's clock.
test('player clock stays aligned with time-stretched output', async () => {
  test.setTimeout(180_000);
  const { app, page } = await launch();

  await page.waitForFunction(() => '__lyraTest' in window);

  for (const [rate, engine, toleranceMs] of [
    [1, 'finer', 1],
    [0.75, 'finer', 10],
    [0.5, 'finer', 10],
    [0.25, 'finer', 10],
    [0.5, 'faster', 10],
    [0.25, 'faster', 10],
  ] as const) {
    const r = await page.evaluate(([rt, en]) => window.__lyraTest.stretchCheck(rt, en), [rate, engine] as const);
    const worst = Math.max(...r.errorsMs.map(Math.abs));

    console.log(`rate ${rate} ${engine}: errors ${r.errorsMs.join(' ')} ms; render ${r.realtimeFactor.toFixed(3)}× realtime`);
    expect(r.errorsMs, `rate ${rate} ${engine}`).toHaveLength(16);
    expect(worst, `rate ${rate} ${engine}`).toBeLessThanOrEqual(toleranceMs);
    // Offline render speed as a proxy for audio-thread headroom (dropouts).
    expect(r.realtimeFactor, `rate ${rate} ${engine}`).toBeLessThan(0.5);
  }

  await app.close();
});

// Clicks at 1000 + 600·k ms; the loop holds the clicks at 2800 and 3400 ms, 300 ms in from either end,
// so each lap hears both, 600 ms of song apart, across the jump back as well.
test('the player plays a loop over and over, on the clock', async () => {
  test.setTimeout(120_000);
  const { app, page } = await launch();
  const loop = { fromMs: 2500, toMs: 3700 };

  await page.waitForFunction(() => '__lyraTest' in window);

  for (const [rate, engine, toleranceMs] of [
    [1, 'finer', 1],
    [0.5, 'finer', 10],
    [0.25, 'faster', 10],
  ] as const) {
    const clicks = await page.evaluate(([rt, en, lp]) => window.__lyraTest.loopCheck(rt, en, lp, 4), [rate, engine, loop] as const);
    const label = `rate ${rate} ${engine}`;

    console.log(`${label}: ${clicks.map((c) => `${c.songMs}@${c.atMs}`).join(' ')}`);
    expect(clicks, label).toHaveLength(8);

    clicks.forEach((c, i) => {
      expect(Math.abs(c.songMs - (i % 2 ? 3400 : 2800)), `${label}, click ${i}`).toBeLessThanOrEqual(toleranceMs);

      // The jump lands on a 128-frame boundary, up to 2.7 ms (of output) late.
      if (i > 0) expect(Math.abs(c.atMs - clicks[i - 1]!.atMs - 600 / rate), `${label}, gap ${i}`).toBeLessThanOrEqual(toleranceMs + 3);
    });
  }

  await app.close();
});
