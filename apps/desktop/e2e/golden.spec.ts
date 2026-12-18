// Golden frames of the export renderer at 1280×720. Baselines are per platform (Playwright appends
// it to the file name); after an intended visual change, refresh them with
//   pnpm test:e2e golden --update-snapshots
import { expect, test, type Page } from '@playwright/test';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { launch, retimeAndReopen, setupProject, tempDir, type Timing } from './app';
import './test-api';

const LYRICS = ['Hello world', 'sing along with me', 'here we go again', 'la la la'].join('\n');
const LINE_STARTS = [3000, 4800, 9000, 11400];
// 400 ms per syllable. Two lines per page: page 1 shows from 0.5 s (2.5 s lead-in), page 2 after it.
const timing: Timing = (line, k) => [LINE_STARTS[line]! + k * 400, LINE_STARTS[line]! + (k + 1) * 400];

const FRAMES: [name: string, ms: number][] = [
  ['before-page', 300],
  ['page-shown', 1000],
  ['mid-syllable', 3600], // halfway through "lo"
  ['gap', 4500], // line 1 sung, line 2 not started
  ['line-end', 6800], // line 2 just finished
  ['after-page-swap', 9200], // page 2, halfway through "here"
];

test('golden frames of the classic paged wipe', async () => {
  const dir = await tempDir();
  // Fixed fontconfig: text rasterizes the same whatever the machine's font settings are.
  const env = { FONTCONFIG_FILE: join(__dirname, 'fixtures/fonts.conf') };
  const first = await launch(env);
  const folder = await setupProject(first, { dir, seconds: 14, lyrics: LYRICS });
  // New projects roll; these frames guard the page-swap look from before styles existed.
  const { app, page } = await retimeAndReopen(first, folder, timing, env, (doc) => {
    doc.paging.mode = 'pageSwap';
  });

  const stills = await page.evaluate((times) => window.__lyraTest.renderStills(times, 1280, 720), FRAMES.map(([, ms]) => ms));

  stills.forEach((dataUrl, i) => {
    const png = Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');

    // Solid fills render identically everywhere and anti-aliased edge pixels are ignored by the
    // comparison, so the per-pixel threshold can be strict: an 8/255 shift of the sung color fails.
    expect.soft(png).toMatchSnapshot(`${FRAMES[i]![0]}.png`, { maxDiffPixelRatio: 0.001, threshold: 0.01 });
  });

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

// Two singers, and backing vocals sung over the third line.
const STYLED_LYRICS = ['[Mira]', 'Hello world', 'sing along with me', '[Theo]', 'here we go again', '(la la la)'].join('\n');
const STYLED_STARTS = [3000, 4800, 9000, 9400];
const styledTiming: Timing = (line, k) => [STYLED_STARTS[line]! + k * 400, STYLED_STARTS[line]! + (k + 1) * 400];
const PAGES_OF_3 = { mode: 'pageSwap', linesPerPage: 3 };

type Variant = { style?: Record<string, unknown>; paging?: Record<string, unknown>; singers?: Record<string, unknown>[] };

const STYLED_FRAMES: [name: string, ms: number, variant: Variant][] = [
  ['rolling', 7200, {}], // the third line has taken the first line's place
  ['backing', 10_000, {}], // halfway through the second "la", at the top
  ['backing-glow', 10_000, { style: { backing: { glow: true } } }],
  ['top-three-lines', 5600, { style: { position: 'top' }, paging: PAGES_OF_3 }],
  ['singer-names', 9600, { style: { singerNames: true }, paging: PAGES_OF_3 }],
  ['word-wipe', 3600, { style: { wipe: 'word' } }], // three quarters through "Hello"
  ['line-wipe', 3600, { style: { wipe: 'line' } }], // halfway through the line
  ['soft-edge', 3200, { style: { softEdge: true } }], // halfway through "Hel"
  ['countdown', 1500, { style: { countdown: { enabled: true } } }], // two dots left
  ['title-card', 1000, { style: { titleCard: true }, paging: { leadInMs: 500 } }],
  // Mira's lines are sung in her box; Theo's waits in his, below it.
  ['singers-apart', 7000, { paging: { singers: 'apart' } }],
  // The countdown first, then the name; the line on the left margin.
  ['align-left', 1500, { style: { align: 'left', singerNames: true, countdown: { enabled: true } } }],
  ['align-right', 7200, { style: { align: 'right' } }],
  // Mira's box moved to the top left, bigger, in Oswald and left-aligned; Theo's alone at the bottom.
  [
    'singer-box-moved',
    7000,
    {
      paging: { singers: 'apart' },
      singers: [{ font: { family: 'Lyra Oswald', size: 0.1 }, align: 'left', place: { x: 0.08, y: 0.1 } }],
    },
  ],
];

test('golden frames of the styles', async () => {
  const dir = await tempDir();
  const env = { FONTCONFIG_FILE: join(__dirname, 'fixtures/fonts.conf') };
  const first = await launch(env);
  const folder = await setupProject(first, { dir, seconds: 14, lyrics: STYLED_LYRICS });
  const { app, page } = await retimeAndReopen(first, folder, styledTiming, env);

  for (const [name, ms, variant] of STYLED_FRAMES) await expectStill(page, name, ms, variant);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

// Theo sings "along with" in Mira's second line; at 5.8 s the wipe is halfway through "long".
const DUET_FRAMES: [name: string, ms: number, variant: Variant][] = [
  ['duet-line', 5800, {}],
  ['duet-line-soft-edge', 5800, { style: { softEdge: true } }],
];

test('golden frames of a line two singers sing', async () => {
  const dir = await tempDir();
  const env = { FONTCONFIG_FILE: join(__dirname, 'fixtures/fonts.conf') };
  const first = await launch(env);
  const folder = await setupProject(first, { dir, seconds: 14, lyrics: STYLED_LYRICS });
  const { app, page } = await retimeAndReopen(first, folder, styledTiming, env, (doc) => {
    const theo = (doc as unknown as { singers: { id: string }[] }).singers[1]!.id;

    for (const word of doc.lines[1]!.words.slice(1, 3)) for (const s of word.syllables) s.singerId = theo;
  });

  for (const [name, ms, variant] of DUET_FRAMES) await expectStill(page, name, ms, variant);

  await app.close();
  await rm(dir, { recursive: true, force: true });
});

async function expectStill(page: Page, name: string, ms: number, variant: Variant): Promise<void> {
  const [dataUrl] = await page.evaluate(([t, v]) => window.__lyraTest.renderStills([t], 1280, 720, v), [ms, variant] as const);
  const png = Buffer.from(dataUrl!.slice(dataUrl!.indexOf(',') + 1), 'base64');

  expect.soft(png).toMatchSnapshot(`${name}.png`, { maxDiffPixelRatio: 0.001, threshold: 0.01 });
}

const PATTERNS = ['flow', 'aurora', 'bokeh', 'waves', 'stars'] as const;

test('golden frames of the generated backgrounds', async () => {
  const dir = await tempDir();
  const env = { FONTCONFIG_FILE: join(__dirname, 'fixtures/fonts.conf') };
  const first = await launch(env);
  const folder = await setupProject(first, { dir, seconds: 14, lyrics: STYLED_LYRICS });
  const { app, page } = await retimeAndReopen(first, folder, styledTiming, env);

  for (const pattern of PATTERNS) {
    // Just after the first line starts, as it lights up.
    const background = { kind: 'generated', color: '#0b0b16', dim: 0, generated: { pattern, speed: 1, followSinging: true } };
    const [dataUrl] = await page.evaluate((v) => window.__lyraTest.renderStills([3100], 1280, 720, v), { background });
    const png = Buffer.from(dataUrl!.slice(dataUrl!.indexOf(',') + 1), 'base64');

    // Software WebGL (SwiftShader) may round a little differently on another CPU.
    expect.soft(png).toMatchSnapshot(`generated-${pattern}.png`, { maxDiffPixelRatio: 0.01, threshold: 0.05 });
  }

  await app.close();
  await rm(dir, { recursive: true, force: true });
});
