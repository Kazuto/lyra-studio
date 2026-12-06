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

/** The video stream's format, as ffprobe reports it. */
function probeVideo(file: string): Record<string, string | number> {
  const probe = JSON.parse(
    execFileSync(ffmpegBin('ffprobe'), ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=codec_name,pix_fmt,width,height', '-of', 'json', file]).toString(),
  ) as { streams: Record<string, string | number>[] };

  return probe.streams[0]!;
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
  // Standard: 5 Mbit/s for the video and 192 kbit/s for the audio, over 10 s, and 10 Mbit of rate buffer.
  await expect(page.getByTestId('export-size')).toHaveText('At most 8 MB');
  await page.getByRole('button', { name: 'Export…' }).click();

  const item = page.getByTestId('queue-item');

  await expect(item.getByTestId('queue-done')).toBeVisible({ timeout: 60_000 });
  await expect(item).toContainText('out.mp4');
  await expect(item).toContainText('720p · 30 fps · Standard');
  console.log('export:', await item.getByTestId('queue-done').textContent());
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

  const item = page.getByTestId('queue-item');

  await expect(item.getByTestId('queue-progress')).toContainText('real time', { timeout: 30_000 });
  await item.getByRole('button', { name: 'Cancel' }).click();
  await expect(item).toHaveAttribute('data-state', 'cancelled', { timeout: 10_000 });
  const files = await readdir(dir);

  expect(files.filter((f) => f.startsWith('cancelled'))).toEqual([]);

  // It can go again.
  await item.getByRole('button', { name: 'Retry' }).click();
  await expect(item.getByTestId('queue-progress')).toContainText('real time', { timeout: 30_000 });
  await item.getByRole('button', { name: 'Cancel' }).click();
  await expect(item).toHaveAttribute('data-state', 'cancelled', { timeout: 10_000 });

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

// Standard at 720p30 over 3 s: the capped video (3500 kbit/s for H.265, 4000 for AV1), 192 kbit/s of audio
// and the rate buffer.
const CODECS = [
  { name: 'H.265', codec: 'hevc', tag: 'hvc1', hint: 'Apple devices', size: 'At most 2 MB' },
  { name: 'AV1', codec: 'av1', tag: 'av01', hint: 'newer devices', size: 'At most 3 MB' },
];

for (const { name, codec, tag, hint, size } of CODECS) {
  test(`export: ${name} in MP4, in BT.709, with a lower size limit`, async () => {
    test.setTimeout(120_000);
    const dir = await tempDir();
    const first = await launch();
    const folder = await setupProject(first, { dir, seconds: 3, lyrics: 'one two' });
    const { app, page } = await retimeAndReopen(first, folder, 300);
    const out = join(dir, `${codec}.mp4`);

    await page.getByRole('button', { name: 'Export MP4' }).click();
    await page.getByRole('radiogroup', { name: 'Resolution' }).getByRole('radio', { name: '720p', exact: true }).check();
    await expect(page.getByTestId('codec-hint')).toContainText('Plays everywhere');
    await page.getByRole('radiogroup', { name: 'Codec' }).getByRole('radio', { name }).check();
    await expect(page.getByText(`MP4 · ${name}`)).toBeVisible();
    await expect(page.getByTestId('codec-hint')).toContainText(hint);
    await expect(page.getByTestId('export-size')).toHaveText(size);
    await stubDialogs(app, { save: out });
    await page.getByRole('button', { name: 'Export…' }).click();

    const item = page.getByTestId('queue-item');

    await expect(item).toContainText(`720p · 30 fps · Standard · ${name}`);
    await expect(item.getByTestId('queue-done')).toBeVisible({ timeout: 60_000 });

    const probe = JSON.parse(
      execFileSync(ffmpegBin('ffprobe'), [
        '-v', 'error', '-select_streams', 'v:0',
        '-show_entries',
        'stream=codec_name,codec_tag_string,pix_fmt,width,height,color_space,color_primaries,color_transfer,color_range',
        '-of', 'json', out,
      ]).toString(),
    ) as { streams: Record<string, string | number>[] };

    // H.265 is tagged hvc1, which Apple's players need.
    expect(probe.streams[0]).toMatchObject({
      codec_name: codec,
      codec_tag_string: tag,
      pix_fmt: 'yuv420p',
      width: 1280,
      height: 720,
      color_space: 'bt709',
      color_primaries: 'bt709',
      color_transfer: 'bt709',
      color_range: 'tv',
    });

    // The sung color comes through the same as with H.264.
    expect(countColor(frameAt(out, 1.45), [0x2f, 0x7b, 0xff])).toBeGreaterThan(1000);

    await app.close();
    await rm(dir, { recursive: true, force: true });
  });
}

test('export: 1440p and 4K, at the size asked for, remembered for the next export', async () => {
  test.setTimeout(180_000);
  const [dir, userData] = await Promise.all([tempDir(), tempDir()]);
  const env = { LYRA_USER_DATA: userData };
  const first = await launch(env);
  const folder = await setupProject(first, { dir, seconds: 2, lyrics: 'one two' });
  const { app, page } = await retimeAndReopen(first, folder, 300, env);
  const resolution = page.getByRole('radiogroup', { name: 'Resolution' });

  await page.getByRole('button', { name: 'Export MP4' }).click();

  for (const [label, file, width, height] of [
    ['1440p', 'qhd.mp4', 2560, 1440],
    ['4K', 'uhd.mp4', 3840, 2160],
  ] as const) {
    await resolution.getByRole('radio', { name: label, exact: true }).check();
    await page.getByRole('radiogroup', { name: 'Quality' }).getByRole('radio', { name: 'Small' }).check();
    await stubDialogs(app, { save: join(dir, file) });
    await page.getByRole('button', { name: 'Export…' }).click();
    await expect(page.getByTestId('queue-item').filter({ hasText: file }).getByTestId('queue-done')).toBeVisible({ timeout: 120_000 });
    expect(probeVideo(join(dir, file))).toMatchObject({ codec_name: 'h264', pix_fmt: 'yuv420p', width, height });
  }

  await page.getByRole('button', { name: 'Clear finished' }).click();
  await expect(page.getByTestId('queue-item')).toHaveCount(0);
  await app.close();

  // The settings come back with the next start of the app.
  const again = await launch(env);

  await stubDialogs(again.app, { open: folder });
  await again.page.getByRole('button', { name: 'Open project…' }).click();
  await again.page.getByRole('button', { name: 'Export MP4' }).click();
  await expect(again.page.getByRole('radiogroup', { name: 'Resolution' }).getByRole('radio', { name: '4K', exact: true })).toBeChecked();
  await expect(again.page.getByRole('radiogroup', { name: 'Quality' }).getByRole('radio', { name: 'Small' })).toBeChecked();
  await again.app.close();
  await rm(dir, { recursive: true, force: true });
});
