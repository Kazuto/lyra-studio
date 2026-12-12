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
