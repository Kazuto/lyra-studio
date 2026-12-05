// The start screen: recently opened projects, newest first, and opening one again.
import { expect, test } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { launch, setupProject, tempDir } from './app';

test('the start screen lists recent projects and opens them; nothing else can be opened that way; the menu switches and closes', async () => {
  const [dir, userData] = await Promise.all([tempDir(), tempDir()]);
  const first = await launch({ LYRA_USER_DATA: userData });
  const older = await setupProject(first, { dir, name: 'Older', seconds: 5, lyrics: 'one two' });

  await first.app.close();

  const second = await launch({ LYRA_USER_DATA: userData });

  await second.page.getByRole('button', { name: 'New project…' }).click();
  await second.page.getByLabel('Title').fill('Newer');
  await second.page.getByLabel('Title').press('Tab');
  await second.app.close();

  const { app, page } = await launch({ LYRA_USER_DATA: userData });
  const rows = page.getByRole('region', { name: 'Recent projects' }).getByRole('button');

  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText('Newer');
  await expect(rows.nth(0).locator('.tag')).toHaveText('New');
  await expect(rows.nth(1)).toContainText('Older');
  await expect(rows.nth(1).locator('.tag')).toHaveText('Lyrics only');
  await expect(rows.nth(1)).toContainText('0:05');

  await page.getByLabel('Search projects').fill('old');
  await expect(rows).toHaveCount(1);

  // The editor may only name folders main put on the list.
  const refused = await page.evaluate(() => window.lyra.project.openRecent('/').then(() => 'opened', (e: Error) => e.message));

  expect(refused).toContain('not in the recent list');

  await rows.nth(0).click();
  await expect(page.getByTestId('timeline')).toBeVisible();
  await expect(page.locator('.syl')).toHaveText(['one', 'two']);
  expect(older).toBe(join(dir, 'Older.lyra'));

  // The menu switches to another recent project; saves meant for the one before it are refused.
  const menu = page.getByRole('button', { name: 'Menu' });

  await menu.click();
  await expect(page.getByRole('menuitem', { name: /Older/ })).toHaveCount(0); // the open one
  await page.getByRole('menuitem', { name: /Newer/ }).click();
  await expect(page.getByLabel('Title')).toHaveValue('Newer');
  const stale = await page.evaluate(() => window.lyra.project.save('stale', '{}').then(() => 'saved', (e: Error) => e.message));

  expect(stale).toContain('no longer open');

  // Ctrl+W and the menu's Close project lead back to the start screen, closing the project in main too.
  await page.keyboard.press('Control+w');
  await expect(rows).toHaveCount(2);
  const closed = await page.evaluate(() => window.lyra.project.save('stale', '{}').then(() => 'saved', (e: Error) => e.message));

  expect(closed).toContain('No project is open');
  await rows.nth(1).click();
  await expect(page.getByTestId('timeline')).toBeVisible();
  await menu.click();
  await page.getByRole('menuitem', { name: 'Close project' }).click();
  await expect(rows).toHaveCount(2);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
