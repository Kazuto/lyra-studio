// The update notice: a newer release on GitHub (a local stand-in here) shows a banner until it's dismissed;
// an older one shows nothing; the check can be turned off and on from the menu.
import { expect, test, type Page } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer, type IncomingHttpHeaders, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { launch, opened, setupProject, stubShell, tempDir } from './app';

const RELEASES = 'https://github.com/Kazuto/lyra-studio/releases';

/** Answers like GitHub's "latest release" API with the release tagged `tag.current`. */
async function serveReleases(): Promise<{
  server: Server;
  url: string;
  tag: { current: string };
  requests: IncomingHttpHeaders[];
}> {
  const tag = { current: 'v99.0.0' };
  const requests: IncomingHttpHeaders[] = [];
  const server = createServer((req, res) => {
    requests.push(req.headers);
    res.writeHead(200, { 'content-type': 'application/json' }).end(
      JSON.stringify({
        tag_name: tag.current,
        html_url: `${RELEASES}/tag/${tag.current}`,
        draft: false,
        prerelease: false,
      }),
    );
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  return { server, url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/latest`, tag, requests };
}

const settingsOf = async (userData: string) =>
  JSON.parse(await readFile(join(userData, 'settings.json'), 'utf8'));
const notice = (page: Page) => page.evaluate(() => window.lyra.update.notice());

test('a newer release shows a banner on the start screen and in the workspace, until it is dismissed', async () => {
  const { server, url, requests } = await serveReleases();
  const userData = await tempDir();
  const launched = await launch({ LYRA_USER_DATA: userData, LYRA_UPDATE_URL: url });
  const { app, page } = launched;
  const version = await app.evaluate(({ app }) => app.getVersion());
  const banner = page.getByTestId('update-banner');

  await expect(banner).toContainText('Lyra Studio 99.0.0 is available.');
  // Nothing but the request: the app's version as its user agent, no cookies.
  expect(requests).toHaveLength(1);
  expect(requests[0]!['user-agent']).toBe(`Lyra-Studio/${version}`);
  expect(requests[0]!['cookie']).toBeUndefined();

  await setupProject(launched, { dir: await tempDir(), lyrics: 'one two' });
  await expect(page.getByTestId('timeline')).toBeVisible();
  await expect(banner).toBeVisible();

  await stubShell(app);
  await banner.getByRole('button', { name: 'Download' }).click();
  await expect.poll(() => opened(app)).toEqual([`${RELEASES}/tag/v99.0.0`]);

  await banner.getByRole('button', { name: 'Dismiss' }).click();
  await expect(banner).toBeHidden();
  expect((await settingsOf(userData)).dismissedUpdate).toBe('99.0.0');
  await app.close();

  // Dismissed for good, and GitHub isn't asked again within a day.
  const again = await launch({ LYRA_USER_DATA: userData, LYRA_UPDATE_URL: url });

  expect(await notice(again.page)).toBeNull();
  await expect(again.page.getByTestId('update-banner')).toHaveCount(0);
  expect(requests).toHaveLength(1);
  await again.app.close();
  server.close();
});

test('an older release shows nothing; the check can be turned off, and on again', async () => {
  const { server, url, tag, requests } = await serveReleases();
  const userData = await tempDir();

  tag.current = 'v0.0.0';

  const first = await launch({ LYRA_USER_DATA: userData, LYRA_UPDATE_URL: url });

  await expect.poll(async () => (await settingsOf(userData)).updateCheck?.latest?.version).toBe('0.0.0');
  expect(await notice(first.page)).toBeNull();
  await expect(first.page.getByTestId('update-banner')).toHaveCount(0);

  const menu = first.page.getByRole('button', { name: 'Menu' });
  const checkbox = first.page.getByRole('menuitemcheckbox', { name: 'Check for updates on start' });

  await menu.click();
  await expect(checkbox).toBeChecked();
  await checkbox.click();
  await expect.poll(async () => (await settingsOf(userData)).checkForUpdates).toBe(false);
  await first.app.close();

  // A day later, with the check off: GitHub isn't asked.
  tag.current = 'v99.0.0';
  await writeFile(
    join(userData, 'settings.json'),
    JSON.stringify({ ...(await settingsOf(userData)), updateCheck: null }),
  );

  const { app, page } = await launch({ LYRA_USER_DATA: userData, LYRA_UPDATE_URL: url });
  const checkboxNow = page.getByRole('menuitemcheckbox', { name: 'Check for updates on start' });

  await page.getByRole('button', { name: 'Menu' }).click();
  await expect(checkboxNow).not.toBeChecked();
  expect(requests).toHaveLength(1);

  // Turning it on checks right away.
  await checkboxNow.click();
  await expect(page.getByTestId('update-banner')).toContainText('Lyra Studio 99.0.0 is available.');
  expect(requests).toHaveLength(2);
  await app.close();
  server.close();
});
