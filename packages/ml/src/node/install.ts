// Installs alignment models into <root>/<id>/<sha8>/ (the app's userData/models, or LYRA_MODELS_DIR).
// Separate from ./index.ts (the `./install` entry) so main can use it without loading onnxruntime.
// Each file streams to .partial, is hashed on the way and renamed once its sha256 matches; the
// .verified marker is written last, so a folder without it is an unfinished download. Installing a
// model removes its other versions: they were pinned by an earlier registry and are no longer used.
import { createHash } from 'node:crypto';
import { access, mkdir, open, readdir, rename, rm, statfs, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { modelBytes, type ModelInfo } from '../models.ts';

/** Left free on the disk besides the model itself. */
const SPACE_MARGIN_BYTES = 200 * 1024 * 1024;

export type Fetch = (url: string, init: { signal?: AbortSignal }) => Promise<Response>;

export interface InstallOptions {
  fetch: Fetch;
  signal?: AbortSignal;
  onProgress?: (done: number, total: number) => void;
  /** Test-only: replaces https://huggingface.co in the file URLs. */
  baseUrl?: string;
}

export function modelDir(root: string, model: ModelInfo): string {
  const onnx = model.files.find((f) => f.name === 'model.onnx');

  if (!onnx) throw new Error(`model ${model.id} has no model.onnx`);

  return join(root, model.id, onnx.sha256.slice(0, 8));
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

export function isInstalled(root: string, model: ModelInfo): Promise<boolean> {
  return exists(join(modelDir(root, model), '.verified'));
}

const megabytes = (bytes: number) => `${Math.ceil(bytes / 1024 / 1024)} MB`;

/** Downloads whatever is missing of `model` and returns its folder. */
export async function installModel(root: string, model: ModelInfo, options: InstallOptions): Promise<string> {
  const dir = modelDir(root, model);

  if (await exists(join(dir, '.verified'))) return dir;

  await mkdir(dir, { recursive: true });
  const total = modelBytes(model);
  const { bavail, bsize } = await statfs(dir);

  if (bavail * bsize < total + SPACE_MARGIN_BYTES) {
    throw new Error(`Not enough disk space: the model needs ${megabytes(total)}, ${megabytes(bavail * bsize)} are free.`);
  }

  let done = 0;

  options.onProgress?.(done, total);

  for (const file of model.files) {
    const target = join(dir, file.name);

    // Files are only renamed into place after their checksum matched.
    if (!(await exists(target))) {
      const url = options.baseUrl ? file.url.replace('https://huggingface.co', options.baseUrl) : file.url;

      await fetchVerified(url, file.sha256, target, options.fetch, options.signal, (n) => {
        done += n;
        options.onProgress?.(done, total);
      });
    } else done += file.bytes;
  }

  await writeFile(join(dir, '.verified'), '');

  for (const version of await readdir(dirname(dir))) {
    if (version !== basename(dir)) await rm(join(dirname(dir), version), { recursive: true, force: true });
  }

  options.onProgress?.(total, total);

  return dir;
}

/** Streams `url` to `target`, which only appears once its sha256 matched. */
export async function fetchVerified(
  url: string,
  sha256: string,
  target: string,
  fetch: Fetch,
  signal?: AbortSignal,
  onBytes?: (n: number) => void,
): Promise<void> {
  const name = basename(target);
  const response = await fetch(url, { signal });

  if (!response.ok || !response.body) throw new Error(`Could not download ${name} (HTTP ${response.status}).`);

  const partial = `${target}.partial`;
  const hash = createHash('sha256');
  const out = await open(partial, 'w');

  try {
    const reader = response.body.getReader();

    for (;;) {
      const { done, value } = await reader.read();

      if (done) break;

      hash.update(value);
      await out.write(value);
      onBytes?.(value.byteLength);
    }
  } catch (error) {
    await out.close();
    await rm(partial, { force: true });
    throw error;
  }

  await out.close();

  if (hash.digest('hex') !== sha256) {
    await rm(partial, { force: true });
    throw new Error(`The downloaded ${name} is damaged (checksum mismatch). Please try again.`);
  }

  await rename(partial, target);
}
