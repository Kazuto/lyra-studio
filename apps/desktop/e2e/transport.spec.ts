import { expect, test, type Page } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { launch, setupProject, tempDir } from './app';

async function positionMs(page: Page): Promise<number> {
  const text = (await page.getByTestId('position').textContent()) ?? '';
  const m = /(\d+):(\d+)\.(\d+)/.exec(text);

  if (!m) throw new Error(`unexpected position text: ${text}`);

  return Number(m[1]) * 60_000 + Number(m[2]) * 1000 + Number(m[3]);
}

async function advanceOver(page: Page, wallMs: number): Promise<number> {
  const before = await positionMs(page);

  await page.waitForTimeout(wallMs);

  return (await positionMs(page)) - before;
}

test('realtime playback: play/pause with Space, half speed advances at half rate', async () => {
  const dir = await tempDir();
  const launched = await launch();
  const { app, page } = launched;

  await setupProject(launched, { dir, name: 'Play', seconds: 20, lyrics: 'la la la' });

  const play = page.getByRole('button', { name: 'Play' });

  await expect(play).toBeEnabled();
  await page.locator('body').press('Space');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  const normal = await advanceOver(page, 1000);

  expect(normal).toBeGreaterThan(800);
  expect(normal).toBeLessThan(1200);

  await page.locator('body').press('Space');
  await expect(play).toBeVisible();
  expect(await advanceOver(page, 300)).toBe(0);

  await page.getByRole('radiogroup', { name: 'Speed' }).getByRole('radio', { name: '0.5×', exact: true }).check();
  await page.locator('body').press('Space');
  const half = await advanceOver(page, 1000);

  console.log(`advance over 1 s: ${normal} ms at 100%, ${half} ms at 50%`);
  expect(half).toBeGreaterThan(400);
  expect(half).toBeLessThan(600);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
