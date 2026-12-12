// Help: the log file, "Report a problem…" (what goes into the GitHub issue, home folder hidden), the log
// folder and About.
import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { launch, tempDir } from './app';

test('errors reach the log; a problem report shows it without the home folder and opens a filled-in issue', async () => {
  const userData = await tempDir();
  const { app, page } = await launch({ LYRA_USER_DATA: userData });
  const version = await app.evaluate(({ app }) => app.getVersion());
  const opened = () => app.evaluate(() => (globalThis as { opened?: string[] }).opened ?? []);

  await app.evaluate(({ shell }) => {
    const g = globalThis as { opened?: string[] };
    const record = async (target: string) => void (g.opened ??= []).push(target);

    shell.openExternal = record as typeof shell.openExternal;
    shell.openPath = (async (target: string) => (await record(target), '')) as typeof shell.openPath;
  });

  // Main's console, with the home folder in it, and the renderer's uncaught errors, rate-limited.
  await app.evaluate(({ app }) => console.warn(`[test] saved ${app.getPath('home')}/Songs/a.lyra`));
  await page.evaluate(() => {
    setTimeout(() => {
      throw new Error('boom from the test');
    });
    void Promise.reject(new Error('rejected in the test'));
  });

  const logFile = join(userData, 'logs', 'main.log');

  await expect.poll(() => readFile(logFile, 'utf8')).toContain('boom from the test');
  await page.evaluate(() =>
    Promise.all(Array.from({ length: 25 }, (_, i) => window.lyra.log.error(`flood ${i}`))),
  );

  const log = await readFile(logFile, 'utf8');

  expect(log.split('\n')[0]).toContain(`Lyra Studio ${version} on `);
  expect(log).toContain('unhandled rejection: Error: rejected in the test');
  // 20 a minute, the two errors before included.
  expect(log.match(/\[renderer\] flood/g)).toHaveLength(18);

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Report a problem…' }).click();

  const dialog = page.getByRole('dialog', { name: 'Report a problem' });
  const home = await app.evaluate(({ app }) => app.getPath('home'));

  await expect(dialog.getByTestId('report-fields')).toContainText(version);
  await expect(dialog.getByTestId('report-fields')).toContainText('not used since the app started');
  await expect(dialog.getByTestId('report-logs')).toContainText('[test] saved ~/Songs/a.lyra');
  await expect(dialog.getByTestId('report-logs')).toContainText('boom from the test');
  await expect(dialog.getByTestId('report-logs')).not.toContainText(home);

  await dialog.getByRole('button', { name: 'Open GitHub' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(opened).toHaveLength(1);

  const issue = new URL((await opened())[0]!);

  expect(issue.origin + issue.pathname).toBe('https://github.com/Kazuto/lyra-studio/issues/new');
  expect(issue.searchParams.get('template')).toBe('bug.yml');
  expect(issue.searchParams.get('version')).toBe(version);
  expect(issue.searchParams.get('logs')).toContain('[test] saved ~/Songs/a.lyra');

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'Open log folder' }).click();
  await expect.poll(async () => (await opened())[1]).toBe(join(userData, 'logs'));

  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('menuitem', { name: 'About Lyra Studio' }).click();
  await expect(page.getByTestId('about-version')).toHaveText(`Version ${version} · beta`);
  await expect(page.getByRole('dialog', { name: 'Lyra Studio' })).toContainText('GNU General Public License');

  await app.close();
});
