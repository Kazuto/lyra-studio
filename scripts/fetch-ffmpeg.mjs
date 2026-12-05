#!/usr/bin/env node
// Downloads pinned, checksummed static GPL ffmpeg/ffprobe builds into
// apps/desktop/resources/bin/<platform>-<arch>/ (bundled as extraResources at packaging time).
// Usage: node scripts/fetch-ffmpeg.mjs [--target linux-x64|win32-x64]
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdir, mkdtemp, readdir, rm, writeFile, chmod } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// BtbN FFmpeg-Builds, release/9.1 branch, GPL variant (includes libx264). Hashes from the release's checksums.sha256.
const BTBN = 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45';
const TARGETS = {
  'linux-x64': {
    url: `${BTBN}/ffmpeg-n9.1-7-gb19b76de55-linux64-gpl-9.1.tar.xz`,
    sha256: '1baa4ab43583a6c9882e7c7e61ed3bf16f8f09254c9a4265d616c30fe1fdf173',
    binaries: ['ffmpeg', 'ffprobe'],
  },
  'win32-x64': {
    url: `${BTBN}/ffmpeg-n9.1-7-gb19b76de55-win64-gpl-9.1.zip`,
    sha256: '9eed0a1d7afe36f2ecb44c03104a545c62ef87cc017f7d862ea18bffe0204a14',
    binaries: ['ffmpeg.exe', 'ffprobe.exe'],
  },
  // macOS (evermeet.cx for x64, osxexperts.net for arm64) gets pinned in M5.
};

const arg = process.argv.indexOf('--target');
const target = arg > 0 ? process.argv[arg + 1] : `${process.platform}-${process.arch}`;
const spec = TARGETS[target];

if (!spec) {
  console.error(`No pinned ffmpeg build for ${target} yet. Known targets: ${Object.keys(TARGETS).join(', ')}`);
  process.exit(1);
}

const dest = join(root, 'apps/desktop/resources/bin', target);

if (spec.binaries.every((b) => existsSync(join(dest, b)))) {
  console.log(`ffmpeg for ${target} already present in ${dest}`);
  process.exit(0);
}

const work = await mkdtemp(join(tmpdir(), 'lyra-ffmpeg-'));

try {
  const archive = join(work, spec.url.split('/').pop());

  console.log(`downloading ${spec.url}`);
  const res = await fetch(spec.url);

  if (!res.ok) throw new Error(`download failed: ${res.status} ${res.statusText}`);

  await writeFile(archive, Buffer.from(await res.arrayBuffer()));

  const hash = createHash('sha256');

  for await (const chunk of createReadStream(archive)) hash.update(chunk);

  const actual = hash.digest('hex');

  if (actual !== spec.sha256) throw new Error(`checksum mismatch for ${archive}: ${actual}`);

  const out = join(work, 'x');

  await mkdir(out);

  if (archive.endsWith('.zip')) {
    try {
      execFileSync('unzip', ['-q', archive, '-d', out]);
    } catch {
      execFileSync('tar', ['-xf', archive, '-C', out]); // bsdtar on Windows reads zip
    }
  } else {
    execFileSync('tar', ['-xJf', archive, '-C', out]);
  }

  const [top] = await readdir(out);

  await mkdir(dest, { recursive: true });

  for (const b of spec.binaries) {
    await copyFile(join(out, top, 'bin', b), join(dest, b));
    await chmod(join(dest, b), 0o755);
  }

  await copyFile(join(out, top, 'LICENSE.txt'), join(dest, 'LICENSE-ffmpeg.txt'));
  await writeFile(join(dest, 'SOURCE.json'), `${JSON.stringify({ url: spec.url, sha256: spec.sha256 }, null, 2)}\n`);
  console.log(`installed ${spec.binaries.join(', ')} into ${dest}`);
} finally {
  await rm(work, { recursive: true, force: true });
}
