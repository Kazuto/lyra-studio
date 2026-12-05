import { createHash } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile, mkdir } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { installModel, isInstalled, modelDir, type InstallOptions } from '../src/node/install.ts';
import type { ModelInfo } from '../src/models.ts';

const ONNX = new Uint8Array(200_000).map((_, i) => i * 7);
const VOCAB = new TextEncoder().encode('{"<pad>": 0, "|": 1, "A": 2}');
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

let server: Server;
let base: string;
const requests: string[] = [];
/** Paths that send their first chunk and then hang until the client gives up. */
const stalled = new Set<string>();

beforeAll(async () => {
  server = createServer((req, res) => {
    requests.push(req.url!);
    const body = req.url!.endsWith('model.onnx') ? ONNX : req.url!.endsWith('vocab.json') ? VOCAB : null;

    if (!body) return res.writeHead(404).end();

    res.writeHead(200, { 'content-length': body.byteLength });

    if (stalled.has(req.url!)) res.write(body.subarray(0, 1000));
    else res.end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => {
  server.closeAllConnections();
  server.close();
});

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'lyra-models-'));
  requests.length = 0;
  stalled.clear();
});
afterEach(() => rm(root, { recursive: true, force: true }));

function model(onnxSha = sha(ONNX)): ModelInfo {
  return {
    id: 'test-model',
    name: 'Test',
    languages: ['en'],
    license: 'MIT',
    source: 'https://example.com',
    files: [
      { name: 'model.onnx', url: 'https://huggingface.co/test/resolve/abc/model.onnx', sha256: onnxSha, bytes: ONNX.byteLength },
      { name: 'vocab.json', url: 'https://huggingface.co/test/resolve/abc/vocab.json', sha256: sha(VOCAB), bytes: VOCAB.byteLength },
    ],
    onsetOffsetMs: 0,
    lineTailMs: 200,
  };
}

const options = (o: Partial<InstallOptions> = {}): InstallOptions => ({ fetch: (url, init) => fetch(url, init), baseUrl: base, ...o });

describe('installModel', () => {
  it('downloads, verifies and marks the model; a second call fetches nothing', async () => {
    const progress: [number, number][] = [];
    const dir = await installModel(root, model(), options({ onProgress: (done, total) => progress.push([done, total]) }));

    expect(dir).toBe(join(root, 'test-model', sha(ONNX).slice(0, 8)));
    expect((await readdir(dir)).sort()).toEqual(['.verified', 'model.onnx', 'vocab.json']);
    expect(requests).toEqual(['/test/resolve/abc/model.onnx', '/test/resolve/abc/vocab.json']);
    const total = ONNX.byteLength + VOCAB.byteLength;

    expect(progress[0]).toEqual([0, total]);
    expect(progress.at(-1)).toEqual([total, total]);
    expect(progress.every(([done], i) => i === 0 || done >= progress[i - 1]![0])).toBe(true);
    expect(await isInstalled(root, model())).toBe(true);

    requests.length = 0;
    await installModel(root, model(), options());
    expect(requests).toEqual([]);
  });

  it('removes the versions of the model installed before, and nothing else', async () => {
    const old = join(root, 'test-model', '0123abcd');
    const other = join(root, 'other-model', '89abcdef');

    await Promise.all([old, other].map((d) => mkdir(d, { recursive: true }).then(() => writeFile(join(d, '.verified'), ''))));
    const dir = await installModel(root, model(), options());

    expect(await readdir(join(root, 'test-model'))).toEqual([basename(dir)]);
    expect(await readdir(other)).toEqual(['.verified']);
  });

  it('keeps files that were verified before and fetches only the rest', async () => {
    const dir = modelDir(root, model());

    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, 'model.onnx'), ONNX);
    await installModel(root, model(), options());
    expect(requests).toEqual(['/test/resolve/abc/vocab.json']);
  });

  it('rejects a file whose checksum does not match and leaves nothing behind', async () => {
    const bad = model('0'.repeat(64));

    await expect(installModel(root, bad, options())).rejects.toThrow('model.onnx is damaged');
    expect(await readdir(modelDir(root, bad))).toEqual([]);
    expect(await isInstalled(root, bad)).toBe(false);
  });

  it('a missing file gives a readable error', async () => {
    const missing = { ...model(), files: [{ ...model().files[0]!, url: 'https://huggingface.co/test/nothing' }] };

    await expect(installModel(root, missing, options())).rejects.toThrow('Could not download model.onnx (HTTP 404).');
  });

  it('cancelling removes the partial file', async () => {
    stalled.add('/test/resolve/abc/model.onnx');
    const abort = new AbortController();
    const install = installModel(root, model(), options({ signal: abort.signal, onProgress: (done) => done > 0 && abort.abort() }));

    await expect(install).rejects.toThrow();
    expect(await readdir(modelDir(root, model()))).toEqual([]);
  });
});
