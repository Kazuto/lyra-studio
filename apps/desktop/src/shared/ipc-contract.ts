// The typed API the preload exposes to the renderer as `window.lyra`, and the channels behind it.
import type { MediaRef } from '@lyra/core';
import type { SegmentResult } from '@lyra/ml';
import type { ExportOptions, ExportProgress, ExportResult } from './export-job';
import type { AlignSegmentRequest, MlProgressPhase } from './ml-protocol';

export const IPC = {
  projectCreate: 'lyra:project:create',
  projectOpen: 'lyra:project:open',
  projectSave: 'lyra:project:save',
  audioImport: 'lyra:audio:import',
  audioLoad: 'lyra:audio:load',
  audioImportStem: 'lyra:audio:import-stem',
  mlStatus: 'lyra:ml:status',
  mlModels: 'lyra:ml:models',
  mlDownload: 'lyra:ml:download',
  mlCancelDownload: 'lyra:ml:cancel-download',
  /** main → editor. */
  mlDownloadProgress: 'lyra:ml:download-progress',
  mlAlign: 'lyra:ml:align',
  mlCancelAlign: 'lyra:ml:cancel-align',
  /** main → editor. */
  mlAlignProgress: 'lyra:ml:align-progress',
  mlLoadFlags: 'lyra:ml:load-flags',
  mlSaveFlags: 'lyra:ml:save-flags',
  settingsGet: 'lyra:settings:get',
  settingsUpdate: 'lyra:settings:update',
  beforeClose: 'lyra:window:before-close',
  readyToClose: 'lyra:window:ready-to-close',
  exportStart: 'lyra:export:start',
  exportCancel: 'lyra:export:cancel',
  /** main → editor, and export window → main. */
  exportProgress: 'lyra:export:progress',
  // Between main and the export window only.
  exportJob: 'lyra:export:job',
  exportSpawned: 'lyra:export:spawned',
  exportFinished: 'lyra:export:finished',
  exportAbort: 'lyra:export:abort',
} as const;

export interface OpenedProject {
  /** Folder name, e.g. "My Song.lyra". */
  name: string;
  /** project.json as stored; the renderer parses (and migrates) it with @lyra/core. */
  projectJson: string;
  /** project.json was damaged and the previous save was loaded instead. */
  recoveredFromBackup: boolean;
}

/** Per-machine preferences, stored by main in userData/settings.json. */
export interface AppSettings {
  /** Tap delay measured by calibration (reaction time + unaccounted latency), at rate 1. */
  calibrationMs: number;
  /** Rubber Band engine for slowed-down playback: 'finer' (R3) sounds better, 'faster' (R2) costs less CPU. */
  stretchEngine: 'finer' | 'faster';
  /** Automatic timing on the GPU when it works ('auto'), or always on the CPU. */
  mlProvider: 'auto' | 'cpu';
}

export const DEFAULT_SETTINGS: AppSettings = { calibrationMs: 0, stretchEngine: 'finer', mlProvider: 'auto' };

/** An alignment model of the registry, and whether it is downloaded. */
export interface ModelState {
  id: string;
  name: string;
  languages: readonly string[];
  license: string;
  source: string;
  bytes: number;
  installed: boolean;
}

export interface DownloadProgress {
  id: string;
  done: number;
  total: number;
}

export type DownloadResult = { ok: true } | { ok: false; cancelled: boolean; error: string };

export interface AlignRequest {
  modelId: string;
  /** Project-relative path of the audio to align to: the vocal stem, or the song. */
  mediaPath: string;
  segments: AlignSegmentRequest[];
}

export interface AlignProgress {
  /** 'decoding' is main preparing the audio; the rest come from the worker. */
  phase: 'decoding' | MlProgressPhase;
  done: number;
  total: number;
}

export type AlignResult = { ok: true; segments: SegmentResult[] } | { ok: false; cancelled: boolean; error: string };

/** Separated tracks of the song, made with a tool such as Ultimate Vocal Remover. */
export type StemKind = 'vocals' | 'instrumental';

export interface LoadedAudio {
  media: MediaRef;
  /** Number of decoded frames at AUDIO_SAMPLE_RATE. */
  frames: number;
  /** lyra-media:// URL of the interleaved stereo Float32 PCM (see shared/audio-format). */
  pcmUrl: string;
  /** lyra-media:// URL of the Int16 [min, max] waveform peaks. */
  peaksUrl: string;
}

export interface LyraApi {
  readonly productName: string;
  readonly versions: { readonly electron: string; readonly chrome: string; readonly node: string };
  readonly project: {
    /** Asks where to create a new project folder. Null if cancelled. */
    create(): Promise<OpenedProject | null>;
    /** Asks for a project folder to open. Null if cancelled. */
    open(): Promise<OpenedProject | null>;
    /** Atomically replaces project.json of this window's project. */
    save(projectJson: string): Promise<void>;
  };
  readonly audio: {
    /** Asks for an audio/video file, copies it into media/ and decodes it. Null if cancelled. */
    import(): Promise<LoadedAudio | null>;
    /** Decodes (or loads from cache/) a file already in the project. */
    load(path: string): Promise<LoadedAudio>;
    /** Asks for a stem and copies it into stems/ (not decoded for playback). Null if cancelled. */
    importStem(kind: StemKind): Promise<MediaRef | null>;
  };
  readonly ml: {
    /** Starts the ML worker if needed and reports its onnxruntime version. */
    status(): Promise<{ ortVersion: string }>;
    models(): Promise<ModelState[]>;
    /** Downloads a model; a second call for the same model joins the running download. */
    download(id: string): Promise<DownloadResult>;
    cancelDownload(id: string): Promise<void>;
    /** Sets the download progress listener, replacing the previous one. */
    onDownloadProgress(listener: (progress: DownloadProgress) => void): void;
    /** Aligns the segments' syllables to the audio (one job per window). */
    align(request: AlignRequest): Promise<AlignResult>;
    cancelAlign(): Promise<void>;
    /** Sets the alignment progress listener, replacing the previous one. */
    onAlignProgress(listener: (progress: AlignProgress) => void): void;
    /** The low-confidence flags of this window's project (cache/align/flags.json), or null. */
    loadFlags(): Promise<string | null>;
    saveFlags(json: string): Promise<void>;
  };
  readonly settings: {
    get(): Promise<AppSettings>;
    update(patch: Partial<AppSettings>): Promise<AppSettings>;
  };
  readonly export: {
    /**
     * Asks where to save, then renders `projectJson` (the current, saved document) to MP4. Resolves
     * when the export finished, failed or was cancelled; cancelled also when the save dialog was.
     */
    start(options: ExportOptions, projectJson: string): Promise<ExportResult>;
    cancel(): Promise<void>;
    /** Sets the progress listener, replacing the previous one. */
    onProgress(listener: (progress: ExportProgress) => void): void;
  };
  /** True when launched by the e2e tests (LYRA_TEST=1). */
  readonly testMode: boolean;
  /**
   * Runs `flush` when the window is about to close, then lets it close. Main waits at most a few
   * seconds, so pending autosaves must be quick.
   */
  onBeforeClose(flush: () => Promise<void>): void;
}
