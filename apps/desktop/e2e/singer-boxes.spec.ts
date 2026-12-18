import { expect, test, type Page } from '@playwright/test';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { launch, retimeAndReopen, setSlider, setupProject, tempDir } from './app';

interface SavedSinger {
  name: string;
  font?: { size?: number };
  align?: string;
  place?: { x: number; y: number };
}

async function savedSingers(page: Page, folder: string): Promise<SavedSinger[]> {
  await expect(page.locator('.save-state')).toHaveText('Saved', { timeout: 5000 });

  return (JSON.parse(await readFile(join(folder, 'project.json'), 'utf8')) as { singers: SavedSinger[] })
    .singers;
}

test('singer boxes: a look of their own, dragged and nudged in the preview, put back with a double-click', async () => {
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, {
    dir,
    lyrics: '[Mira]\nHello world\n[Theo]\nsing along with me',
  });
  const { app, page } = await retimeAndReopen(first, folder, 300);
  const boxes = page.getByTestId('singer-boxes');
  const mira = boxes.getByLabel('Mira’s box');
  const settings = page.getByTestId('singer-box-settings');

  await page.getByRole('tab', { name: 'Style' }).click();
  await expect(boxes).toHaveCount(0);
  await page.getByRole('radio', { name: 'Apart' }).check();
  await expect(boxes.locator('[data-singer]')).toHaveCount(2);

  // Mira's box gets its own size and alignment from the popover in the layout.
  await page.getByRole('button', { name: 'Mira’s box' }).click();
  await setSlider(settings.getByLabel('Size'), 100);
  await settings.getByRole('radio', { name: 'Right' }).check();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('singer-box').first()).toContainText('Own look');
  expect((await savedSingers(page, folder))[0]).toMatchObject({ font: { size: 100 / 1080 }, align: 'right' });

  // A drag moves the box as far as the pointer, in one undo step (Shift: no snapping).
  const before = (await mira.boundingBox())!;

  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.keyboard.down('Shift');
  await page.mouse.move(before.x + before.width / 2 - 120, before.y + before.height / 2 - 90, { steps: 6 });
  await page.keyboard.up('Shift');
  await page.mouse.up();

  const after = (await mira.boundingBox())!;

  expect(after.x - before.x).toBeCloseTo(-120, 0);
  expect(after.y - before.y).toBeCloseTo(-90, 0);
  const moved = (await savedSingers(page, folder))[0]!.place!;

  expect(moved).toEqual({ x: expect.any(Number), y: expect.any(Number) });
  await expect(page.getByTestId('singer-box').first()).toContainText('Own look · Moved');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  expect((await savedSingers(page, folder))[0]!.place).toBeUndefined();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  expect((await savedSingers(page, folder))[0]!.place).toEqual(moved);

  // The arrow keys move a focused box 10 pixels of the video at a time.
  await mira.focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  const nudged = (await savedSingers(page, folder))[0]!.place!;

  expect(nudged.x).toBeCloseTo(moved.x - 20 / 1920, 6);

  // Theo stays where the stack is; a double-click puts Mira back with him.
  await mira.dblclick();
  expect((await savedSingers(page, folder))[0]!.place).toBeUndefined();
  expect((await savedSingers(page, folder))[1]).toEqual({ id: expect.any(String), name: 'Theo' });

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
