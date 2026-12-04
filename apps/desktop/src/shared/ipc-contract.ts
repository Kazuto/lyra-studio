// The typed API the preload exposes to the renderer as `window.lyra`, and the channels behind it.
import type { MediaRef } from '@lyra/core';
import type { ExportOptions, ExportProgress, ExportResult } from './export-job';

export const IPC = {
  projectCreate: 'lyra:project:create',
  projectOpen: 'lyra:project:open',
  projectSave: 'lyra:project:save',
  audioImport: 'lyra:audio:import',
  audioLoad: 'lyra:audio:load',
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
}

export const DEFAULT_SETTINGS: AppSettings = { calibrationMs: 0, stretchEngine: 'finer' };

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
