#!/usr/bin/env node
// Writes apps/desktop/out/notices/THIRD_PARTY_NOTICES.txt, which the packages ship next to the app: ffmpeg,
// Rubber Band, every npm package the build bundled (out/notices/*.json, see electron.vite.config.ts) or ships
// in node_modules (ONNX Runtime), each with its licence text, and the credits of the timing models.
// Run after `electron-vite build`. Usage: node scripts/third-party-notices.mjs [--target linux-x64|win32-x64|darwin-arm64]
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODELS } from '../packages/ml/src/models.ts';
import { FFMPEG_BUILDS } from './ffmpeg-builds.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const desktop = join(root, 'apps/desktop');
const noticesDir = join(desktop, 'out/notices');
const arg = process.argv.indexOf('--target');
const target = arg > 0 ? process.argv[arg + 1] : `${process.platform}-${process.arch}`;

/** CSS that Tailwind inlines into the stylesheet, so the build doesn't see it as modules. */
const INLINED_CSS = ['tailwindcss', 'tw-animate-css'];
const LICENSE_FILE = /^(licen[cs]e|copying|notice)([.-].*)?$/i;
/**
 * Licence texts for packages that ship none, from their repository at that version (scripts/notices/). ONNX
 * Runtime's notices cover what its native library includes.
 */
const VENDORED_TEXTS = {
  'onnxruntime-common@1.31.1': ['onnxruntime-1.31.1/LICENSE'],
  'onnxruntime-node@1.31.1': ['onnxruntime-1.31.1/LICENSE', 'onnxruntime-1.31.1/ThirdPartyNotices.txt'],
};
const RULE = '-'.repeat(100);

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** The folder of package `name` as Node would find it from `folder`, or null. */
function findPackage(name, folder) {
  const paths = createRequire(join(folder, 'package.json')).resolve.paths(name) ?? [];
  const found = paths.map((p) => join(p, name)).find((p) => existsSync(join(p, 'package.json')));

  return found ? realpathSync(found) : null;
}

/** The app's runtime dependencies (node_modules in the package) and theirs, as folders. */
function runtimeFolders() {
  const folders = new Set();

  const visit = (folder) => {
    const pkg = readJson(join(folder, 'package.json'));

    for (const name of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
      const dep = findPackage(name, folder);

      if (!dep && pkg.optionalDependencies?.[name]) continue;

      if (!dep) throw new Error(`${name}, a dependency of ${pkg.name}, isn't installed`);

      if (!folders.has(dep)) {
        folders.add(dep);
        visit(dep);
      }
    }
  };

  visit(desktop);

  return [...folders];
}

function bundledFolders() {
  if (!existsSync(noticesDir)) throw new Error(`${noticesDir} is missing: run \`electron-vite build\` first`);

  const lists = readdirSync(noticesDir).filter((f) => f.endsWith('.json'));

  return [
    ...lists.flatMap((f) => readJson(join(noticesDir, f))),
    ...INLINED_CSS.map((name) => findPackage(name, desktop)),
  ];
}

function licenseOf(pkg) {
  if (typeof pkg.license === 'string') return pkg.license;

  if (pkg.license?.type) return pkg.license.type;

  return pkg.licenses?.map((l) => l.type ?? l).join(' OR ') || 'see below';
}

/** One entry per package and version, with its licence texts. */
function packages(folders) {
  const byId = new Map();

  for (const folder of folders) {
    const pkg = readJson(join(folder, 'package.json'));
    const id = `${pkg.name}@${pkg.version}`;

    if (byId.has(id)) continue;

    const files = readdirSync(folder)
      .filter((f) => LICENSE_FILE.test(f))
      .sort()
      .map((f) => join(folder, f));
    const vendored = (VENDORED_TEXTS[id] ?? []).map((f) => join(root, 'scripts/notices', f));
    const texts = (files.length > 0 ? files : vendored).map((f) => readFileSync(f, 'utf8').trim());

    if (texts.length === 0) {
      throw new Error(`${id} comes without a licence text: add it from its repository to VENDORED_TEXTS`);
    }

    byId.set(id, {
      name: pkg.name,
      version: pkg.version,
      license: licenseOf(pkg),
      homepage: pkg.homepage,
      texts,
    });
  }

  return [...byId.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
}

function ffmpegSection() {
  const dir = join(desktop, 'resources/bin', target);
  const sourceFile = join(dir, 'SOURCE.json');
  const build = FFMPEG_BUILDS[target];
  const fetch = `run \`node scripts/fetch-ffmpeg.mjs --target ${target}\``;

  if (!build) throw new Error(`no ffmpeg build is pinned for ${target}`);

  if (!existsSync(sourceFile)) throw new Error(`no ffmpeg for ${target}: ${fetch}`);

  if (JSON.stringify(readJson(sourceFile).archives) !== JSON.stringify(build.archives)) {
    throw new Error(`the ffmpeg for ${target} isn't the pinned one: ${fetch}`);
  }

  const commit = /-g([0-9a-f]+)$/.exec(build.ffmpeg)?.[1];

  return [
    'FFmpeg (ffmpeg and ffprobe), a static build with GPL components (x264, x265 and others)',
    `FFmpeg ${build.ffmpeg}: source at https://git.ffmpeg.org/ffmpeg.git, ${commit ? `commit ${commit}` : `tag ${build.ffmpeg}`}`,
    `Built by ${build.builder}; its build scripts, which name the source of each component: ${build.buildScripts}`,
    ...build.archives.map((a) => `Downloaded from ${a.url} (SHA-256 ${a.sha256})`),
    'GNU General Public License, version 3 or later:',
    '',
    readFileSync(join(dir, 'LICENSE-ffmpeg.txt'), 'utf8').trim(),
  ].join('\n');
}

function rubberBandSection() {
  const build = readFileSync(join(root, 'packages/rubberband/build/build.sh'), 'utf8');
  const version = /^RUBBERBAND_VERSION=(\S+)$/m.exec(build)?.[1];

  return [
    `Rubber Band Library ${version}, https://breakfastquay.com/rubberband/`,
    `Built to WebAssembly from https://breakfastquay.com/files/releases/rubberband-${version}.tar.bz2`,
    'by packages/rubberband/build/build.sh in Lyra Studio’s source code.',
    'GNU General Public License, version 2 or later:',
    '',
    readFileSync(join(root, 'packages/rubberband/COPYING'), 'utf8').trim(),
  ].join('\n');
}

function modelsSection() {
  return [
    'Timing models (not included: automatic timing downloads one when it is first used)',
    '',
    ...MODELS.map((m) => `${m.name}: ${m.license}, ${m.source}`),
    '',
    'Converted to ONNX and quantized for Lyra Studio; the originals’ authors are credited in their model cards.',
  ].join('\n');
}

const npm = packages([...bundledFolders(), ...runtimeFolders()]);
const sections = [
  ffmpegSection(),
  rubberBandSection(),
  ...npm.map((p) =>
    [
      `${p.name} ${p.version} (${p.license})${p.homepage ? `\n${p.homepage}` : ''}`,
      '',
      p.texts.join('\n\n'),
    ].join('\n'),
  ),
  modelsSection(),
];
const text = [
  'Third-party software in Lyra Studio',
  '',
  'Lyra Studio is free software under the GNU General Public License, version 3 or later (LICENSE.txt).',
  'It includes the software below, each under its own licence. Electron’s licences are in LICENSE.electron.txt',
  'and LICENSES.chromium.html next to the app.',
  '',
  'Contents:',
  '  FFmpeg',
  '  Rubber Band Library',
  ...npm.map((p) => `  ${p.name} ${p.version} (${p.license})`),
  '  Timing models',
  '',
  ...sections.flatMap((s) => [RULE, '', s, '']),
].join('\n');

writeFileSync(join(noticesDir, 'THIRD_PARTY_NOTICES.txt'), text);
console.log(`wrote THIRD_PARTY_NOTICES.txt for ${target}: ffmpeg, Rubber Band, ${npm.length} npm packages`);
