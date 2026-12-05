import { expect, test } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { launch, retimeAndReopen, setupProject, tempDir } from './app';

const BUNDLED = [
  'Lyra Noto Sans',
  'Lyra Inter',
  'Lyra Montserrat',
  'Lyra Nunito',
  'Lyra Oswald',
  'Lyra Playfair Display',
];

test('lines are drawn in bundled and installed fonts, and in Noto Sans when the font is missing', async () => {
  const dir = await tempDir();
  const env = { FONTCONFIG_FILE: join(__dirname, 'fixtures/fonts.conf') };
  const first = await launch(env);
  const folder = await setupProject(first, { dir, seconds: 6, lyrics: 'Hello world' });
  const { app, page } = await retimeAndReopen(first, folder, 400, env, (doc) => {
    doc.style.font.family = 'Mira Grotesk';
  });

  // The project's font isn't on this computer, and the editor says so.
  const warning = page.getByTestId('font-missing');

  await expect(warning).toContainText('“Mira Grotesk”');
  await warning.getByRole('button', { name: 'Dismiss' }).click();
  await expect(warning).toBeHidden();

  // An installed font, the same on most Linux systems if there.
  const installed = (await page.evaluate(() => window.__lyraTest.installedFonts())) ?? [];
  const local = installed.includes('DejaVu Sans') ? 'DejaVu Sans' : installed[0]!;

  expect(installed.length).toBeGreaterThan(0);

  const stills = new Map<string, string>();

  for (const family of [...BUNDLED, local, 'Mira Grotesk']) {
    const [still] = await page.evaluate(
      ([f]) => window.__lyraTest.renderStills([1200], 640, 360, { style: { font: { family: f } } }),
      [family] as const,
    );

    stills.set(family, still!);
  }

  // Each bundled font loads (none falls back to Noto Sans), an installed one draws, a missing one is Noto Sans.
  expect(new Set(BUNDLED.map((f) => stills.get(f))).size).toBe(BUNDLED.length);
  expect(stills.get(local)).not.toBe(stills.get('Lyra Noto Sans'));
  expect(stills.get('Mira Grotesk')).toBe(stills.get('Lyra Noto Sans'));

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
