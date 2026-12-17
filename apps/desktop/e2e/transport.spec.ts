import { expect, test, type Page } from '@playwright/test';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { launch, makeTone, setSlider, setupProject, stubDialogs, tempDir } from './app';
import './test-api';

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

test('changing the speed while playing carries on from where the song is', async () => {
  const dir = await tempDir();
  const launched = await launch();
  const { app, page } = launched;
  const speed = (name: string) => page.getByRole('radiogroup', { name: 'Speed' }).getByRole('radio', { name, exact: true });

  await setupProject(launched, { dir, name: 'Speed', seconds: 20, lyrics: 'la la la' });
  await page.locator('body').press('Space');
  await expect.poll(() => positionMs(page), { timeout: 10_000, intervals: [50] }).toBeGreaterThan(3000);

  // Each change must neither jump back to where the speed was last set nor skip ahead.
  const atFull = await positionMs(page);

  await speed('0.5×').check();
  await page.waitForTimeout(200);
  const slowed = (await positionMs(page)) - atFull;

  await page.waitForTimeout(2000);
  const atHalf = await positionMs(page);

  await speed('1×').check();
  await page.waitForTimeout(200);
  const sped = (await positionMs(page)) - atHalf;

  console.log(`after a speed change: ${slowed} ms (to 50 %), ${sped} ms (to 100 %)`);
  expect(slowed).toBeGreaterThanOrEqual(0);
  expect(slowed).toBeLessThan(500);
  expect(sped).toBeGreaterThanOrEqual(0);
  expect(sped).toBeLessThan(500);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('volume and mute set the output gain and are remembered on this machine', async () => {
  const dir = await tempDir();
  const userData = await tempDir();
  const launched = await launch({ LYRA_USER_DATA: userData });
  const { page } = launched;
  const folder = await setupProject(launched, { dir, name: 'Volume', seconds: 20, lyrics: 'la la la' });
  const volume = page.getByRole('slider', { name: 'Volume' });
  const outputGain = () => page.evaluate(() => window.__lyraTest.outputGain());
  const saved = async () => JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, unknown>;

  await expect(volume).toHaveAttribute('aria-valuenow', '100');
  await page.getByRole('button', { name: 'Play' }).click();
  await setSlider(volume, 50);
  // Squared, so half way on the slider is a quarter of the gain.
  await expect.poll(outputGain).toBeCloseTo(0.25, 2);

  await page.getByRole('button', { name: 'Mute' }).click();
  await expect(volume).toHaveAttribute('aria-valuenow', '0');
  await expect.poll(outputGain).toBeCloseTo(0, 3);
  await page.getByRole('button', { name: 'Pause' }).click();
  await expect.poll(saved).toMatchObject({ volume: 0.5, muted: true });

  await launched.app.close();
  const again = await launch({ LYRA_USER_DATA: userData });

  await stubDialogs(again.app, { open: folder });
  await again.page.getByRole('button', { name: 'Open project…' }).click();
  const volumeAgain = again.page.getByRole('slider', { name: 'Volume' });

  await expect(volumeAgain).toHaveAttribute('aria-valuenow', '0');
  await again.page.getByRole('button', { name: 'Unmute' }).click();
  await expect(volumeAgain).toHaveAttribute('aria-valuenow', '50');
  await expect(again.page.getByRole('button', { name: 'Play' })).toBeEnabled();
  await again.page.getByRole('button', { name: 'Play' }).click();
  await expect.poll(() => again.page.evaluate(() => window.__lyraTest.outputGain())).toBeCloseTo(0.25, 2);

  // At volume 0 there is nothing to unmute to, so the button turns it all the way up.
  await setSlider(volumeAgain, 0);
  await again.page.getByRole('button', { name: 'Unmute' }).click();
  await expect(volumeAgain).toHaveAttribute('aria-valuenow', '100');

  await again.app.close();
  await rm(dir, { recursive: true, force: true });
  await rm(userData, { recursive: true, force: true });
});

test('the player mixes the song and its stems at their gains', async () => {
  const { app, page } = await launch();
  const mixed = (gains: { song: number; instrumental: number; vocals: number }) =>
    page.evaluate((g) => window.__lyraTest.mixCheck(g), gains);

  // The song is 0.5, the instrumental 0.25, the vocals 0.125.
  expect(await mixed({ song: 1, instrumental: 0, vocals: 0 })).toBeCloseTo(0.5, 5);
  expect(await mixed({ song: 0, instrumental: 1, vocals: 0 })).toBeCloseTo(0.25, 5);
  expect(await mixed({ song: 0.5, instrumental: 0, vocals: 0.5 })).toBeCloseTo(0.3125, 5);
  expect(await mixed({ song: 0, instrumental: 1, vocals: 1 })).toBeCloseTo(0.375, 5);

  await app.close();
});

test('vocal balance: goes as far as the stems the project has, and is remembered on this machine', async () => {
  const dir = await tempDir();
  const userData = await tempDir();
  const launched = await launch({ LYRA_USER_DATA: userData });
  const { app, page } = launched;
  const folder = await setupProject(launched, { dir, name: 'Balance', seconds: 20, lyrics: 'la la la' });
  const button = page.getByRole('button', { name: 'Vocal balance' });
  const slider = page.getByRole('slider', { name: 'Balance' });
  const summary = page.getByTestId('balance-summary');
  const mix = () => page.evaluate(() => window.__lyraTest.mixState());

  const addStem = async (kind: 'vocals' | 'instrumental') => {
    const file = join(dir, `${kind}.mp3`);

    makeTone(file, 20);
    await page.getByRole('button', { name: 'Audio files…' }).click();
    await stubDialogs(app, { open: file });
    await page.getByTestId(`stem-${kind}`).getByRole('button', { name: 'Add…' }).click();
    await expect(page.getByTestId(`stem-${kind}`)).toContainText(`${kind}.mp3`);
    await page.getByRole('button', { name: 'Close' }).click();
  };

  // Without stems there is nothing to balance.
  await expect(button).toHaveCount(0);

  // With the vocals only, from the song to the vocals alone; the stem loads when it is first needed.
  await addStem('vocals');
  expect((await mix()).stems).toEqual({});
  await button.click();
  await expect(slider).toHaveAttribute('aria-valuemin', '0');
  await expect(slider).toHaveAttribute('aria-valuemax', '100');
  await expect(summary).toHaveText('The song as it is');
  await setSlider(slider, 40);
  await expect(summary).toHaveText('Music at 60 %');
  await expect.poll(mix).toMatchObject({ gains: { song: 0.6, instrumental: 0, vocals: 0.4 }, stems: { vocals: 'ready' } });

  // Playing on while the balance moves.
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.keyboard.press('Escape');

  // With the instrumental too, from the instrumental alone to the vocals alone.
  await page.getByRole('button', { name: 'Pause' }).click();
  await addStem('instrumental');
  await button.click();
  await expect(slider).toHaveAttribute('aria-valuemin', '-100');
  await setSlider(slider, -100);
  await expect(summary).toHaveText('Instrumental only');
  await expect.poll(mix).toMatchObject({
    gains: { song: 0, instrumental: 1, vocals: 0 },
    stems: { vocals: 'ready', instrumental: 'ready' },
  });

  // Double-click goes back to the song.
  await slider.dblclick();
  await expect(summary).toHaveText('The song as it is');
  await expect.poll(mix).toMatchObject({ gains: { song: 1, instrumental: 0, vocals: 0 } });

  // Arrow keys step through the middle, where a click near it snaps to the song.
  await slider.press('ArrowRight');
  await expect(summary).toHaveText('Music at 99 %');
  await slider.press('ArrowLeft');
  await slider.press('ArrowLeft');
  await expect(summary).toHaveText('Vocals at 99 %');
  await slider.press('ArrowRight');
  await expect(summary).toHaveText('The song as it is');

  await setSlider(slider, 60);
  await expect(summary).toHaveText('Music at 40 %');
  await expect
    .poll(async () => JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8')) as Record<string, unknown>)
    .toMatchObject({ balance: 0.6 });
  await app.close();

  // The next time, the stem it needs comes in as the project opens.
  const again = await launch({ LYRA_USER_DATA: userData });

  await stubDialogs(again.app, { open: folder });
  await again.page.getByRole('button', { name: 'Open project…' }).click();
  await expect(again.page.getByRole('button', { name: 'Play' })).toBeEnabled();
  await expect
    .poll(() => again.page.evaluate(() => window.__lyraTest.mixState()))
    .toMatchObject({ balance: 0.6, gains: { song: 0.4, instrumental: 0, vocals: 0.6 }, stems: { vocals: 'ready' } });
  expect((await again.page.evaluate(() => window.__lyraTest.mixState())).stems.instrumental).toBeUndefined();

  await again.app.close();
  await rm(dir, { recursive: true, force: true });
  await rm(userData, { recursive: true, force: true });
});
