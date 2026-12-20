import { expect, test, type Page } from '@playwright/test';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { choose, launch, retimeAndReopen, setSlider, setupProject, tempDir } from './app';

const LYRICS = '[Mira]\nHello world\n[Theo]\nsing along with me';

/** Pixels of a still of the open project at `ms` that are clearly red. */
function redPixels(page: Page, ms: number): Promise<number> {
  return page.evaluate(async (t) => {
    const [url] = await window.__lyraTest.renderStills([t], 640, 360);
    const image = new Image();

    image.src = url!;
    await image.decode();

    const canvas = new OffscreenCanvas(image.width, image.height);
    const ctx = canvas.getContext('2d')!;

    ctx.drawImage(image, 0, 0);

    const { data } = ctx.getImageData(0, 0, image.width, image.height);
    let red = 0;

    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! > 200 && data[i + 1]! < 60 && data[i + 2]! < 60) red++;
    }

    return red;
  }, ms);
}

test('presets, singer colors and own presets on the Style tab', async () => {
  const dir = await tempDir();
  const env = { LYRA_USER_DATA: join(dir, 'user-data') };
  const first = await launch(env);
  const folder = await setupProject(first, { dir, seconds: 8, lyrics: LYRICS });
  let { app, page } = await retimeAndReopen(first, folder, 300, env);
  const tag = page.getByTestId('preset-tag');
  const preset = page.getByLabel('Preset', { exact: true });

  await page.keyboard.press('2');
  await expect(tag).toHaveText('Preset · Classic');

  // Applying a preset is one undo step.
  await choose(page, preset, 'Neon');
  await expect(tag).toHaveText('Preset · Neon');
  await page.keyboard.press('Control+z');
  await expect(tag).toHaveText('Preset · Classic');
  await page.keyboard.press('Control+Shift+z');
  await expect(tag).toHaveText('Preset · Neon');

  // A singer's own color shows in the video once their line is sung (1000–1900 ms).
  expect(await redPixels(page, 2000)).toBe(0);
  await page.getByLabel('Mira sung fill').fill('#ff0000');
  expect(await redPixels(page, 2000)).toBeGreaterThan(100);

  // A changed style saved as an own preset, applied again after another one.
  await page.getByRole('radio', { name: 'Word' }).check();
  await expect(tag).toHaveText('Preset · Neon · edited');
  await setSlider(page.getByLabel('Line spacing'), 1.2);
  await expect(page.getByText('120 %')).toBeVisible();
  await page.getByRole('button', { name: 'Save preset…' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Mira Night');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(tag).toHaveText('Preset · Mira Night');
  await choose(page, preset, 'Classic');
  await expect(page.getByRole('radio', { name: 'Syllable' })).toBeChecked();
  await choose(page, preset, 'Mira Night');
  await expect(page.getByRole('radio', { name: 'Word' })).toBeChecked();

  // With two singers, each can get a box of their own: saved with the project, not the preset.
  await page.getByRole('radio', { name: 'Apart' }).check();
  await expect(tag).toHaveText('Preset · Mira Night');
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 5000 });
  expect(JSON.parse(await readFile(join(folder, 'project.json'), 'utf8')).paging.singers).toBe('apart');

  // Own presets stay with the app, and can be deleted.
  ({ app, page } = await retimeAndReopen({ app, page, projects: '' }, folder, 300, env));
  await page.getByRole('tab', { name: 'Style' }).click();
  await expect(page.getByRole('radio', { name: 'Apart' })).toBeChecked();
  await expect(page.getByTestId('preset-tag')).toHaveText('Preset · Mira Night');
  await page.getByRole('button', { name: 'Delete this preset' }).click();
  await expect(page.getByTestId('preset-tag')).toHaveText('Custom');
  await page.getByLabel('Preset', { exact: true }).click();
  await expect(page.getByRole('option', { name: 'Classic' })).toBeVisible();
  await expect(page.getByRole('option', { name: 'Mira Night' })).toHaveCount(0);
  await page.keyboard.press('Escape');

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
