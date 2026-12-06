import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ffmpegBin, launch, retimeAndReopen, setSlider, setupProject, stubDialogs, tempDir } from './app';

const WIDTH = 1280;
const HEIGHT = 720;
const PIXELS = WIDTH * HEIGHT;

function ffmpeg(...args: string[]): Buffer {
  return execFileSync(ffmpegBin('ffmpeg'), ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', ...args], {
    maxBuffer: PIXELS * 3 + 1024,
  });
}

/** One decoded frame as RGB, converted back with the BT.709 limited-range matrix the file is tagged with. */
function frameAt(file: string, seconds: number): Buffer {
  return ffmpeg(
    '-ss', String(seconds), '-i', file, '-frames:v', '1',
    '-vf', 'scale=in_color_matrix=bt709:in_range=tv,format=rgb24',
    '-f', 'rawvideo', 'pipe:1',
  );
}

/** Pixels within `tolerance` per channel of `[r, g, b]`. */
function countColor(rgb: Buffer, [r, g, b]: [number, number, number], tolerance = 24): number {
  let n = 0;

  for (let i = 0; i < rgb.length; i += 3) {
    if (Math.abs(rgb[i]! - r) <= tolerance && Math.abs(rgb[i + 1]! - g) <= tolerance && Math.abs(rgb[i + 2]! - b) <= tolerance) n++;
  }

  return n;
}

/** Exports the open project at 720p30 to `out`. */
async function exportVideo({ app, page }: { app: ElectronApplication; page: Page }, out: string): Promise<void> {
  await stubDialogs(app, { save: out });
  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page.getByRole('radiogroup', { name: 'Resolution' }).getByRole('radio', { name: '720p', exact: true }).check();
  await page.getByRole('radiogroup', { name: 'Frame rate' }).getByRole('radio', { name: '30', exact: true }).check();
  await page.getByRole('button', { name: 'Export…' }).click();
  await expect(page.getByTestId('queue-done')).toBeVisible({ timeout: 60_000 });
}

test('an image background fills the video, cropped and dimmed', async () => {
  test.setTimeout(120_000);
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, seconds: 4, lyrics: 'one two' });
  const { app, page } = await retimeAndReopen(first, folder, 500);
  // 4:3, so filling 16:9 cuts off its top and bottom, and with them the blue band at the top.
  const image = join(dir, 'sky.png');

  ffmpeg('-f', 'lavfi', '-i', 'color=red:s=400x300,drawbox=x=0:y=0:w=400:h=30:color=blue:t=fill', '-frames:v', '1', image);
  await stubDialogs(app, { open: image });

  await page.keyboard.press('2');
  await page.getByRole('radio', { name: 'Image' }).check();
  await page.getByRole('button', { name: 'Choose an image…' }).click();
  await expect(page.getByTestId('preview-background')).toHaveJSProperty('naturalWidth', 400);
  await expect(page.getByText('400 × 300')).toBeVisible();
  await setSlider(page.getByLabel('Dim'), 50);

  // Switching to a color and back keeps the image, and undo goes back step by step.
  await page.getByRole('radio', { name: 'Color' }).check();
  await expect(page.getByTestId('preview-background')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Image' }).check();
  await expect(page.getByTestId('preview-background')).toBeVisible();
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('radio', { name: 'Color' })).toBeChecked();
  await page.keyboard.press('Control+z');
  await expect(page.getByRole('radio', { name: 'Image' })).toBeChecked();
  await expect(page.getByLabel('Dim')).toHaveAttribute('aria-valuenow', '50');

  const out = join(dir, 'out.mp4');

  await exportVideo({ app, page }, out);

  // Half as bright, and the lyrics on top.
  const frame = frameAt(out, 0.5);

  expect(countColor(frame, [128, 0, 0])).toBeGreaterThan(PIXELS * 0.8);
  expect(countColor(frame, [0, 0, 128], 40)).toBe(0);
  expect(countColor(frame, [255, 255, 255])).toBeGreaterThan(1000);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('a video background follows the song and loops, in the preview and the export', async () => {
  test.setTimeout(120_000);
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, seconds: 4, lyrics: 'one two' });
  const { app, page } = await retimeAndReopen(first, folder, 500);
  // 2 s: red, then blue.
  const clip = join(dir, 'clip.mp4');

  ffmpeg(
    '-f', 'lavfi', '-i', 'color=red:s=320x180:r=25:d=1',
    '-f', 'lavfi', '-i', 'color=blue:s=320x180:r=25:d=1',
    '-filter_complex', '[0:v][1:v]concat=n=2:v=1[v]', '-map', '[v]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip,
  );
  await stubDialogs(app, { open: clip });

  await page.keyboard.press('2');
  await page.getByRole('radio', { name: 'Video' }).check();
  await page.getByRole('button', { name: 'Choose a video…' }).click();
  const video = page.getByTestId('preview-background');

  await expect.poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  await expect(page.getByText('320 × 180 · 0:02')).toBeVisible();
  expect((await readdir(join(folder, 'cache'))).filter((f) => f.startsWith('preview-media_clip.mp4.'))).toHaveLength(1);

  // At 2.5 s of the song the video is half a second into its second time through.
  await setSlider(page.getByRole('slider', { name: 'Position' }), 2500);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), { timeout: 5000 })
    .toBeCloseTo(0.5, 1);

  const out = join(dir, 'out.mp4');

  await exportVideo({ app, page }, out);

  for (const [seconds, color] of [
    [0.5, [255, 0, 0]],
    [1.5, [0, 0, 255]],
    [2.5, [255, 0, 0]],
    [3.5, [0, 0, 255]],
  ] as const) {
    expect(countColor(frameAt(out, seconds), [...color]), `${seconds} s`).toBeGreaterThan(PIXELS * 0.8);
  }

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

/** The mean of all channels of the rows above `rows`: the waves, away from the lyrics at the bottom. */
function brightness(rgb: Buffer, rows = 450): number {
  let sum = 0;

  for (let i = 0; i < WIDTH * rows * 3; i++) sum += rgb[i]!;

  return sum / (WIDTH * rows * 3);
}

test('a generated background moves with the song and lights up as it is sung, in the export too', async () => {
  test.setTimeout(120_000);
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, seconds: 6, lyrics: 'one two' });
  // Sung from 1 s to 2 s.
  const { app, page } = await retimeAndReopen(first, folder, 500);

  await page.keyboard.press('2');
  await page.getByRole('radio', { name: 'Generated' }).check();
  await expect(page.getByLabel('Pattern')).toHaveValue('aurora');
  await page.getByLabel('Pattern').selectOption({ label: 'Waves' });
  await expect(page.getByTestId('preview-generated')).toBeVisible();
  await expect(page.getByText('Light, in the singers’ colors')).toBeVisible();

  const hex = (await page.locator('.style-extras .color-row .tabular').first().textContent())!;
  const out = join(dir, 'out.mp4');

  await exportVideo({ app, page }, out);

  const baseRgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  const [early, later, sung, calm] = [0.2, 0.6, 1.1, 5.8].map((s) => frameAt(out, s));

  expect(countColor(early!, baseRgb, 8)).toBeLessThan(PIXELS * 0.95);
  expect(Buffer.compare(early!, later!)).not.toBe(0);
  expect(brightness(sung!)).toBeGreaterThan(brightness(calm!) * 1.2);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
