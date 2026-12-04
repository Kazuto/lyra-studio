import { contextBridge, ipcRenderer } from 'electron';
import { PRODUCT_NAME } from '@lyra/core';
import type { ExportProgress } from '../shared/export-job';
import { IPC, type LyraApi } from '../shared/ipc-contract';

let flushBeforeClose: (() => Promise<void>) | null = null;
let exportProgress: ((progress: ExportProgress) => void) | null = null;

ipcRenderer.on(IPC.exportProgress, (_event, progress: ExportProgress) => exportProgress?.(progress));

ipcRenderer.on(IPC.beforeClose, () => {
  void Promise.resolve()
    .then(() => flushBeforeClose?.())
    .catch((error: unknown) => console.error('[preload] flush before close failed', error))
    .finally(() => ipcRenderer.send(IPC.readyToClose));
});

const api: LyraApi = {
  productName: PRODUCT_NAME,
  versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
  project: {
    create: () => ipcRenderer.invoke(IPC.projectCreate),
    open: () => ipcRenderer.invoke(IPC.projectOpen),
    save: (projectJson) => ipcRenderer.invoke(IPC.projectSave, projectJson),
  },
  audio: {
    import: () => ipcRenderer.invoke(IPC.audioImport),
    load: (path) => ipcRenderer.invoke(IPC.audioLoad, path),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    update: (patch) => ipcRenderer.invoke(IPC.settingsUpdate, patch),
  },
  export: {
    start: (options, projectJson) => ipcRenderer.invoke(IPC.exportStart, options, projectJson),
    cancel: () => ipcRenderer.invoke(IPC.exportCancel),
    onProgress(listener) {
      exportProgress = listener;
    },
  },
  testMode: process.env['LYRA_TEST'] === '1',
  onBeforeClose(flush) {
    flushBeforeClose = flush;
  },
};

contextBridge.exposeInMainWorld('lyra', api);
