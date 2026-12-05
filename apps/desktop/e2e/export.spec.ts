import { expect, test } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { ffmpegBin, launch, retimeAndReopen, setupProject, stubDialogs, tempDir } from './app';

const WIDTH = 1280;
const HEIGHT = 720;

/** One decoded frame as RGB, converted back with the BT.709 limited-range matrix the file is tagged with. */
function frameAt(file: string, seconds: number): Buffer {
  return execFileSync(ffmpegBin('ffmpeg'), [
    '-nostdin', '-hide_banner', '-loglevel', 'error',
    '-ss', String(seconds), '-i', file, '-frames:v', '1',
    '-vf', 'scale=in_color_matrix=bt709:in_range=tv,format=rgb24',
    '-f', 'rawvideo', 'pipe:1',
  ], { maxBuffer: WIDTH * HEIGHT * 3 + 1024 });
}

/** Pixels within `tolerance` per channel of `[r, g, b]`. */
function countColor(rgb: Buffer, [r, g, b]: [number, number, number], tolerance = 24): number {
  let n = 0;

  for (let i = 0; i < rgb.length; i += 3) {
    if (Math.abs(rgb[i]! - r) <= tolerance && Math.abs(rgb[i + 1]! - g) <= tolerance && Math.abs(rgb[i + 2]! - b) <= tolerance) n++;
  }

  return n;
}

test('export: 10 s at 720p30 gives H.264/AAC in BT.709 with the sung part in the sung color', async () => {
  test.setTimeout(120_000);
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, seconds: 10, lyrics: 'one two three four' });
  const { app, page } = await retimeAndReopen(first, folder, 500); // one 1.0–1.5 s … four 2.5–3.0 s

  const out = join(dir, 'out.mp4');

  await stubDialogs(app, { save: out });
  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page.getByRole('radiogroup', { name: 'Resolution' }).getByRole('radio', { name: '720p', exact: true }).check();
  await page.getByRole('radiogroup', { name: 'Frame rate' }).getByRole('radio', { name: '30', exact: true }).check();
  await page.getByRole('button', { name: 'Export…' }).click();
  await expect(page.getByTestId('export-done')).toBeVisible({ timeout: 60_000 });
  console.log('export:', await page.getByTestId('export-done').textContent());
  expect(await readdir(dir)).not.toContain('out.mp4.partial');

  const probe = JSON.parse(
    execFileSync(ffmpegBin('ffprobe'), [
      '-v', 'error', '-count_frames',
      '-show_entries', 'stream=codec_type,codec_name,pix_fmt,width,height,color_space,color_primaries,color_transfer,color_range,nb_read_frames',
      '-of', 'json', out,
    ]).toString(),
  ) as { streams: Record<string, string | number>[] };
  const video = probe.streams.find((s) => s.codec_type === 'video')!;
  const audio = probe.streams.find((s) => s.codec_type === 'audio')!;

  expect(video).toMatchObject({
    codec_name: 'h264',
    pix_fmt: 'yuv420p',
    width: WIDTH,
    height: HEIGHT,
    color_space: 'bt709',
    color_primaries: 'bt709',
    color_transfer: 'bt709',
    color_range: 'tv',
  });
  expect(Math.abs(Number(video.nb_read_frames) - 300)).toBeLessThanOrEqual(1);
  expect(audio.codec_name).toBe('aac');

  // Classic theme: sung fill #2f7bff, unsung fill white. Before the first syllable nothing is sung;
  // at 2.25 s "one two" and half of "three" are.
  const SUNG: [number, number, number] = [0x2f, 0x7b, 0xff];
  const before = frameAt(out, 0.9);

  expect(countColor(before, SUNG)).toBe(0);
  expect(countColor(before, [255, 255, 255])).toBeGreaterThan(1000);
  const during = frameAt(out, 2.25);

  expect(countColor(during, SUNG)).toBeGreaterThan(1000);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('export: cancelling stops ffmpeg and leaves no file behind', async () => {
  test.setTimeout(120_000);
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, seconds: 120, lyrics: 'one two three four' });
  const { app, page } = await retimeAndReopen(first, folder, 500);

  await stubDialogs(app, { save: join(dir, 'cancelled.mp4') });
  await page.getByRole('button', { name: 'Export MP4' }).click();
  await page.getByRole('radiogroup', { name: 'Frame rate' }).getByRole('radio', { name: '60', exact: true }).check();
  await page.getByRole('button', { name: 'Export…' }).click();
  await expect(page.getByTestId('export-progress')).toContainText('real time', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Cancel export' }).click();
  await expect(page.getByText('Export cancelled.')).toBeVisible({ timeout: 10_000 });
  const files = await readdir(dir);

  expect(files.filter((f) => f.startsWith('cancelled'))).toEqual([]);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
