#!/usr/bin/env node
// Downloads the pinned, checksummed static GPL ffmpeg/ffprobe builds (scripts/ffmpeg-builds.mjs) into
// apps/desktop/resources/bin/<platform>-<arch>/ (bundled as extraResources at packaging time). On a target
// this machine runs, it checks that ffmpeg has the encoders the export needs.
// Usage: node scripts/fetch-ffmpeg.mjs [--target linux-x64|win32-x64|darwin-arm64]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync } from 'node:fs';
import { chmod, copyFile, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FFMPEG_BUILDS, REQUIRED_ENCODERS } from './ffmpeg-builds.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const host = `${process.platform}-${process.arch}`;
const arg = process.argv.indexOf('--target');
const target = arg > 0 ? process.argv[arg + 1] : host;
const spec = FFMPEG_BUILDS[target];

if (!spec) {
  console.error(
    `No pinned ffmpeg build for ${target}. Known targets: ${Object.keys(FFMPEG_BUILDS).join(', ')}`,
  );
  process.exit(1);
}

const dest = join(root, 'apps/desktop/resources/bin', target);
const sourceFile = join(dest, 'SOURCE.json');
const source = {
  ffmpeg: spec.ffmpeg,
  builder: spec.builder,
  buildScripts: spec.buildScripts,
  archives: spec.archives,
};

/** Whether the installed build is the pinned one. */
function installed() {
  if (!spec.binaries.every((b) => existsSync(join(dest, b))) || !existsSync(sourceFile)) return false;

  return (
    JSON.stringify(JSON.parse(readFileSync(sourceFile, 'utf8')).archives) === JSON.stringify(spec.archives)
  );
}

async function sha256(path) {
  const hash = createHash('sha256');

  for await (const chunk of createReadStream(path)) hash.update(chunk);

  return hash.digest('hex');
}

function extract(archive, out) {
  if (!archive.endsWith('.zip')) return execFileSync('tar', ['-xJf', archive, '-C', out]);

  try {
    execFileSync('unzip', ['-q', archive, '-d', out]);
  } catch {
    execFileSync('tar', ['-xf', archive, '-C', out]); // bsdtar on Windows reads zip
  }
}

async function install() {
  const work = await mkdtemp(join(tmpdir(), 'lyra-ffmpeg-'));

  try {
    const out = join(work, 'x');

    await mkdir(out);

    for (const { url, sha256: expected } of spec.archives) {
      const archive = join(work, url.split('/').pop());

      console.log(`downloading ${url}`);
      const res = await fetch(url);

      if (!res.ok) throw new Error(`download failed: ${res.status} ${res.statusText}`);

      await writeFile(archive, Buffer.from(await res.arrayBuffer()));

      const actual = await sha256(archive);

      if (actual !== expected) throw new Error(`checksum mismatch for ${archive}: ${actual}`);

      extract(archive, out);
    }

    // BtbN: one folder with bin/ and LICENSE.txt. Flat: the binaries themselves.
    const top = spec.layout === 'btbn' ? join(out, (await readdir(out))[0]) : out;
    const bin = spec.layout === 'btbn' ? join(top, 'bin') : out;

    await rm(dest, { recursive: true, force: true });
    await mkdir(dest, { recursive: true });

    for (const b of spec.binaries) {
      await copyFile(join(bin, b), join(dest, b));
      await chmod(join(dest, b), 0o755);
    }

    await copyFile(
      spec.layout === 'btbn' ? join(top, 'LICENSE.txt') : join(root, 'LICENSE'),
      join(dest, 'LICENSE-ffmpeg.txt'),
    );
    await writeFile(sourceFile, `${JSON.stringify(source, null, 2)}\n`);
    console.log(`installed ${spec.binaries.join(', ')} into ${dest}`);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** ffmpeg must have the export's encoders; only checkable where the target runs. */
function checkEncoders() {
  if (target !== host) {
    console.log(`can't run ${target} binaries here: the encoder check runs on ${target} itself`);

    return;
  }

  const encoders = execFileSync(join(dest, spec.binaries[0]), ['-hide_banner', '-encoders'], {
    encoding: 'utf8',
  });
  const missing = REQUIRED_ENCODERS.filter((e) => !new RegExp(`^ \\S+ ${e} `, 'm').test(encoders));

  if (missing.length > 0) throw new Error(`ffmpeg for ${target} lacks the encoders ${missing.join(', ')}`);

  console.log(`ffmpeg for ${target} has ${REQUIRED_ENCODERS.join(', ')}`);
}

if (installed()) console.log(`ffmpeg for ${target} already present in ${dest}`);
else await install();

checkEncoders();
