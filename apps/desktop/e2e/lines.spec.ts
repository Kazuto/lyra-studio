// The Edit tab's line settings: singer, backing vocals, page breaks and when lines are on screen.
import { expect, test, type Page } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { launch, retimeAndReopen, setupProject, tempDir } from './app';

async function openTimed(lyrics: string) {
  const dir = await tempDir();
  const first = await launch();
  const folder = await setupProject(first, { dir, seconds: 8, lyrics });
  // Back to back from 1 s, 500 ms each.
  const launched = await retimeAndReopen(first, folder, 500);

  return { ...launched, dir };
}

const lineOf = (page: Page, text: string) => page.locator('.line', { has: page.locator('.syl', { hasText: text }) });

test('singer and backing vocals of a line; tapping backing vocals taps only them', async () => {
  const { app, page, dir } = await openTimed('[Mira]\nHello world\n[Theo]\nsing along with me\n(ooh ooh)');

  await expect(page.locator('.line.backing')).toHaveCount(1);
  await expect(lineOf(page, 'sing').locator('.singer-dot')).toHaveAttribute('title', 'Theo');

  await page.locator('.syl', { hasText: 'sing' }).click();
  await page.getByLabel('Singer').selectOption({ label: 'Mira' });
  await expect(lineOf(page, 'sing').locator('.singer-dot')).toHaveAttribute('title', 'Mira');

  // Backing vocals get a lane of their own on the timeline.
  await page.getByLabel('Backing vocals').check();
  await expect(lineOf(page, 'sing')).toHaveClass(/backing/);
  await expect(page.locator('.labels')).toContainText('Backing');
  await page.keyboard.press('Control+z');
  await expect(lineOf(page, 'sing')).not.toHaveClass(/backing/);
  await expect(page.getByLabel('Backing vocals')).not.toBeChecked();

  // Tapping from a backing line goes through the backing lines only.
  await page.locator('.syl', { hasText: 'ooh' }).first().click();
  await page.keyboard.press('Enter');
  await expect(page.locator('.syl.current')).toHaveText('ooh');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.syl.current')).toHaveText('ooh');
  await expect(lineOf(page, 'ooh').locator('.syl.current')).toHaveCount(1);
  await page.keyboard.press('Escape');

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('a new page from a line, by page', async () => {
  const { app, page, dir } = await openTimed('one two\nthree four\nfive six');

  await page.keyboard.press('2');
  await page.getByRole('radio', { name: 'By page' }).check();
  await page.keyboard.press('1');

  // Two lines a page: page 2 starts with "five".
  const startsPage = page.locator('.page-break + .line');

  await expect(startsPage).toHaveCount(1);
  await expect(startsPage).toContainText('five');

  await page.locator('.syl', { hasText: 'three' }).click();
  await page.getByLabel('New page from this line').check();
  await expect(startsPage).toHaveCount(1);
  await expect(startsPage).toContainText('three');
  await page.keyboard.press('Control+z');
  await expect(startsPage).toContainText('five');

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

test('dragging the start of a line’s bar on the Screen lane; undo, and double-click resets it', async () => {
  const { app, page, dir } = await openTimed('one two\nthree four\nfive six');
  const from = page.getByTestId('on-screen-from');

  await page.locator('.syl', { hasText: 'one' }).click();
  await expect(from).toHaveText('0:00.000');

  // Rolling, two rows: "one two" is on the top row from 0 s, at x 50 (the view starts at −500 ms, 10 ms/px).
  const box = (await page.getByTestId('timeline').boundingBox())!;
  const y = box.y + 151;

  await page.keyboard.down('Shift');
  await page.mouse.move(box.x + 51, y);
  await page.mouse.down();
  await page.mouse.move(box.x + 101, y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(from).toHaveText('0:00.500');
  await expect(page.getByRole('button', { name: 'Automatic times' })).toBeVisible();

  await page.keyboard.press('Control+z');
  await expect(from).toHaveText('0:00.000');
  await page.keyboard.press('Control+Shift+z');
  await expect(from).toHaveText('0:00.500');

  await page.mouse.dblclick(box.x + 150, y);
  await expect(from).toHaveText('0:00.000');
  await expect(page.getByRole('button', { name: 'Automatic times' })).toHaveCount(0);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
