// Automatic timing in e2e: a local stand-in for the model host serving the tiny test model, and songs whose
// loudness it follows.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { ffmpegBin } from './app';

const TINY = join(__dirname, '../../../packages/ml/test/fixtures/tiny-ctc');
const MODEL_URL = 'https://huggingface.co/lyra-test/tiny-ctc/resolve/main';

/** Serves the tiny test model (its letters follow loudness) and writes a registry entry for it. */
export async function serveTinyModel(dir: string): Promise<{ server: Server; env: Record<string, string> }> {
  const files = await Promise.all(
    ['model.onnx', 'vocab.json'].map(async (name) => ({ name, bytes: await readFile(join(TINY, name)) })),
  );
  const server = createServer((req, res) => {
    const file = files.find((f) => req.url === `/lyra-test/tiny-ctc/resolve/main/${f.name}`);

    if (file) res.writeHead(200, { 'content-length': file.bytes.byteLength }).end(file.bytes);
    else res.writeHead(404).end();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const registry = join(dir, 'models.json');

  await writeFile(
    registry,
    JSON.stringify([
      {
        id: 'tiny-test',
        name: 'Tiny test model',
        languages: ['en'],
        license: 'GPL-3.0-or-later',
        source: 'packages/ml/test/fixtures/tiny-ctc',
        files: files.map((f) => ({
          name: f.name,
          url: `${MODEL_URL}/${f.name}`,
          sha256: createHash('sha256').update(f.bytes).digest('hex'),
          bytes: f.bytes.byteLength,
        })),
        onsetOffsetMs: 0,
        lineTailMs: 200,
      },
    ]),
  );

  return {
    server,
    env: {
      LYRA_TEST_MODELS: registry,
      LYRA_MODELS_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
      LYRA_MODELS_DIR: join(dir, 'models'),
      LYRA_ML_PROVIDER: 'cpu',
    },
  };
}

/** Silence with 0.6 s tone bursts starting at each of `starts` (seconds). */
export function makeBursts(path: string, starts: number[], seconds: number): void {
  const loud = starts.map((t) => `between(t,${t},${t + 0.6})`).join('+');

  execFileSync(ffmpegBin('ffmpeg'), [
    '-nostdin',
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `aevalsrc='(${loud})*0.5*sin(2*PI*700*t)':s=44100:d=${seconds}`,
    '-ac',
    '2',
    '-c:a',
    'pcm_s16le',
    path,
  ]);
}
