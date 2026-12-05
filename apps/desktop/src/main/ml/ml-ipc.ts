// IPC for automatic timing: model downloads, alignment jobs and the low-confidence flags.
import { app, net, type WebContents } from 'electron';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { findModel, modelBytes, MODELS, type ModelInfo } from '@lyra/ml';
import { installModel, isInstalled, modelDir } from '@lyra/ml/install';
import { IPC, type DownloadResult, type ModelState } from '../../shared/ipc-contract';
import { handle } from '../ipc-handle';
import { settledWindowProject, windowProject } from '../session';
import { ALIGN_CACHE_DIR, cancelAlignJob, runAlignJob, validateAlignRequest } from './align-job';
import { mlStatus } from './ml-host';


/** Where models are installed; LYRA_MODELS_DIR lets tests and developers share one copy. */
function modelsRoot(): string {
  return process.env['LYRA_MODELS_DIR'] ?? join(app.getPath('userData'), 'models');
}

const testMode = process.env['LYRA_TEST'] === '1';

/** The registry, plus (in tests) models from LYRA_TEST_MODELS, a JSON file of ModelInfo. */
async function registry(): Promise<readonly ModelInfo[]> {
  const extra = testMode ? process.env['LYRA_TEST_MODELS'] : undefined;

  return extra ? [...MODELS, ...(JSON.parse(await readFile(extra, 'utf8')) as ModelInfo[])] : MODELS;
}

async function model(id: unknown): Promise<ModelInfo> {
  const found = typeof id === 'string' ? findModel(id, await registry()) : undefined;

  if (!found) throw new Error(`Unknown model: ${String(id)}`);

  return found;
}

interface Download {
  promise: Promise<DownloadResult>;
  abort: AbortController;
  editors: Set<WebContents>;
}

const downloads = new Map<string, Download>();

function download(editor: WebContents, m: ModelInfo): Promise<DownloadResult> {
  const running = downloads.get(m.id);

  if (running) {
    running.editors.add(editor);

    return running.promise;
  }

  const abort = new AbortController();
  const editors = new Set([editor]);
  const promise = installModel(modelsRoot(), m, {
    fetch: (url, init) => net.fetch(url, init),
    signal: abort.signal,
    baseUrl: testMode ? process.env['LYRA_MODELS_BASE_URL'] : undefined,
    onProgress: (done, total) => {
      for (const e of editors) if (!e.isDestroyed()) e.send(IPC.mlDownloadProgress, { id: m.id, done, total });
    },
  })
    .then((): DownloadResult => ({ ok: true }))
    .catch((error: unknown): DownloadResult => {
      const cancelled = abort.signal.aborted;

      return { ok: false, cancelled, error: cancelled ? 'Cancelled.' : error instanceof Error ? error.message : String(error) };
    })
    .finally(() => downloads.delete(m.id));

  downloads.set(m.id, { promise, abort, editors });

  return promise;
}

const flagsPath = (folder: string) => join(folder, ALIGN_CACHE_DIR, 'flags.json');

export function registerMlIpc(): void {
  handle(IPC.mlStatus, () => mlStatus());

  handle(IPC.mlModels, async (): Promise<ModelState[]> =>
    Promise.all(
      (await registry()).map(async (m) => ({
        id: m.id,
        name: m.name,
        languages: m.languages,
        license: m.license,
        source: m.source,
        bytes: modelBytes(m),
        installed: await isInstalled(modelsRoot(), m),
      })),
    ),
  );
  handle(IPC.mlDownload, async (event, id: unknown) => download(event.sender, await model(id)));
  handle(IPC.mlCancelDownload, (_event, id: unknown) => {
    if (typeof id === 'string') downloads.get(id)?.abort.abort();
  });

  handle(IPC.mlAlign, (event, raw: unknown) => {
    const request = validateAlignRequest(raw);
    const { folder } = windowProject(event.sender.id);

    return runAlignJob(event.sender, request, async () => {
      const m = await model(request.modelId);

      if (!(await isInstalled(modelsRoot(), m))) throw new Error(`The model "${m.name}" is not downloaded.`);

      return { folder, model: m, modelDir: modelDir(modelsRoot(), m) };
    });
  });
  handle(IPC.mlCancelAlign, (event) => cancelAlignJob(event.sender.id));

  handle(IPC.mlLoadFlags, async (event) => {
    try {
      return await readFile(flagsPath(windowProject(event.sender.id).folder), 'utf8');
    } catch {
      return null;
    }
  });
  handle(IPC.mlSaveFlags, async (event, json: unknown) => {
    if (typeof json !== 'string') throw new TypeError('flags must be a JSON string');

    const file = flagsPath((await settledWindowProject(event.sender.id)).folder);

    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(`${file}.tmp`, json);
    await rename(`${file}.tmp`, file);
  });
}
