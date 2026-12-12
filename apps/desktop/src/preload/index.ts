import { contextBridge, ipcRenderer } from 'electron';
import { PRODUCT_NAME } from '@lyra/core';
import {
  IPC,
  type AlignProgress,
  type DownloadProgress,
  type HelpDialog,
  type LyraApi,
  type UpdateNotice,
} from '../shared/ipc-contract';
import type { QueueProgress, QueueState } from '../shared/render-queue';

let flushBeforeClose: (() => Promise<void>) | null = null;
let queueChanged: ((state: QueueState) => void) | null = null;
let queueProgress: ((progress: QueueProgress) => void) | null = null;
let downloadProgress: ((progress: DownloadProgress) => void) | null = null;
let alignProgress: ((progress: AlignProgress) => void) | null = null;
let helpShow: ((dialog: HelpDialog) => void) | null = null;
let updateChanged: ((notice: UpdateNotice | null) => void) | null = null;

ipcRenderer.on(IPC.queueChanged, (_event, state: QueueState) => queueChanged?.(state));
ipcRenderer.on(IPC.queueProgress, (_event, progress: QueueProgress) => queueProgress?.(progress));
ipcRenderer.on(IPC.mlDownloadProgress, (_event, progress: DownloadProgress) => downloadProgress?.(progress));
ipcRenderer.on(IPC.mlAlignProgress, (_event, progress: AlignProgress) => alignProgress?.(progress));
ipcRenderer.on(IPC.helpShow, (_event, dialog: HelpDialog) => helpShow?.(dialog));
ipcRenderer.on(IPC.updateChanged, (_event, notice: UpdateNotice | null) => updateChanged?.(notice));

ipcRenderer.on(IPC.beforeClose, () => {
  void Promise.resolve()
    .then(() => flushBeforeClose?.())
    .catch((error: unknown) => console.error('[preload] flush before close failed', error))
    .finally(() => ipcRenderer.send(IPC.readyToClose));
});

const api: LyraApi = {
  productName: PRODUCT_NAME,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  project: {
    create: () => ipcRenderer.invoke(IPC.projectCreate),
    open: () => ipcRenderer.invoke(IPC.projectOpen),
    recent: () => ipcRenderer.invoke(IPC.projectRecent),
    openRecent: (folder) => ipcRenderer.invoke(IPC.projectOpenRecent, folder),
    close: () => ipcRenderer.invoke(IPC.projectClose),
    chooseLocation: () => ipcRenderer.invoke(IPC.projectChooseLocation),
    place: () => ipcRenderer.invoke(IPC.projectPlace),
    importYtmm: () => ipcRenderer.invoke(IPC.projectImportYtmm),
    readRzlrc: () => ipcRenderer.invoke(IPC.projectReadRzlrc),
    save: (id, projectJson) => ipcRenderer.invoke(IPC.projectSave, id, projectJson),
  },
  audio: {
    import: () => ipcRenderer.invoke(IPC.audioImport),
    load: (path) => ipcRenderer.invoke(IPC.audioLoad, path),
    overview: (path) => ipcRenderer.invoke(IPC.audioOverview, path),
    importStem: (kind) => ipcRenderer.invoke(IPC.audioImportStem, kind),
  },
  background: {
    import: (kind) => ipcRenderer.invoke(IPC.backgroundImport, kind),
    preview: (kind, path) => ipcRenderer.invoke(IPC.backgroundPreview, kind, path),
  },
  ml: {
    status: () => ipcRenderer.invoke(IPC.mlStatus),
    models: () => ipcRenderer.invoke(IPC.mlModels),
    download: (id) => ipcRenderer.invoke(IPC.mlDownload, id),
    cancelDownload: (id) => ipcRenderer.invoke(IPC.mlCancelDownload, id),
    onDownloadProgress(listener) {
      downloadProgress = listener;
    },
    align: (request) => ipcRenderer.invoke(IPC.mlAlign, request),
    cancelAlign: () => ipcRenderer.invoke(IPC.mlCancelAlign),
    onAlignProgress(listener) {
      alignProgress = listener;
    },
    loadFlags: () => ipcRenderer.invoke(IPC.mlLoadFlags),
    saveFlags: (json) => ipcRenderer.invoke(IPC.mlSaveFlags, json),
  },
  settings: {
    get: () => ipcRenderer.invoke(IPC.settingsGet),
    update: (patch) => ipcRenderer.invoke(IPC.settingsUpdate, patch),
  },
  presets: {
    list: () => ipcRenderer.invoke(IPC.presetsList),
    save: (preset) => ipcRenderer.invoke(IPC.presetsSave, preset),
    remove: (id) => ipcRenderer.invoke(IPC.presetsRemove, id),
  },
  export: {
    rzlrc: (projectJson) => ipcRenderer.invoke(IPC.exportRzlrc, projectJson),
  },
  queue: {
    state: () => ipcRenderer.invoke(IPC.queueState),
    add: (options) => ipcRenderer.invoke(IPC.queueAdd, options),
    addProjects: (settings) => ipcRenderer.invoke(IPC.queueAddProjects, settings),
    remove: (id) => ipcRenderer.invoke(IPC.queueRemove, id),
    move: (id, delta) => ipcRenderer.invoke(IPC.queueMove, id, delta),
    retry: (id) => ipcRenderer.invoke(IPC.queueRetry, id),
    cancel: (id) => ipcRenderer.invoke(IPC.queueCancel, id),
    start: () => ipcRenderer.invoke(IPC.queueStart),
    pause: () => ipcRenderer.invoke(IPC.queuePause),
    clearFinished: () => ipcRenderer.invoke(IPC.queueClearFinished),
    reveal: (id) => ipcRenderer.invoke(IPC.queueReveal, id),
    onChanged(listener) {
      queueChanged = listener;
    },
    onProgress(listener) {
      queueProgress = listener;
    },
  },
  log: {
    error: (message) => ipcRenderer.invoke(IPC.logError, message),
  },
  help: {
    info: () => ipcRenderer.invoke(IPC.helpInfo),
    report: () => ipcRenderer.invoke(IPC.helpReport),
    openLogFolder: () => ipcRenderer.invoke(IPC.helpOpenLogFolder),
    onShow(listener) {
      helpShow = listener;
    },
  },
  update: {
    notice: () => ipcRenderer.invoke(IPC.updateNotice),
    dismiss: (version) => ipcRenderer.invoke(IPC.updateDismiss, version),
    setEnabled: (on) => ipcRenderer.invoke(IPC.updateSetEnabled, on),
    onChange(listener) {
      updateChanged = listener;
    },
  },
  testMode: process.env['LYRA_TEST'] === '1',
  onBeforeClose(flush) {
    flushBeforeClose = flush;
  },
};

contextBridge.exposeInMainWorld('lyra', api);
