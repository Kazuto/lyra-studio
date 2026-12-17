// The typed API the preload exposes to the renderer as `window.lyra`, and the channels behind it.
import type { ImageRef, MediaRef, NamedPreset, Preset, RzlrcReport, VideoRef } from '@lyra/core';
import type { SegmentResult } from '@lyra/ml';
import { DEFAULT_VIDEO_SETTINGS, type ExportOptions, type VideoSettings } from './export-job';
import type { AlignSegmentRequest, MlProgressPhase } from './ml-protocol';
import type { QueueAddProjectsResult, QueueProgress, QueueState } from './render-queue';

export const IPC = {
  projectCreate: 'lyra:project:create',
  projectOpen: 'lyra:project:open',
  projectSave: 'lyra:project:save',
  projectRecent: 'lyra:project:recent',
  projectOpenRecent: 'lyra:project:open-recent',
  projectClose: 'lyra:project:close',
  projectChooseLocation: 'lyra:project:choose-location',
  projectPlace: 'lyra:project:place',
  projectImportYtmm: 'lyra:project:import-ytmm',
  projectReadRzlrc: 'lyra:project:read-rzlrc',
  audioImport: 'lyra:audio:import',
  audioLoad: 'lyra:audio:load',
  audioOverview: 'lyra:audio:overview',
  audioImportStem: 'lyra:audio:import-stem',
  backgroundImport: 'lyra:background:import',
  backgroundPreview: 'lyra:background:preview',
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
  presetsList: 'lyra:presets:list',
  presetsSave: 'lyra:presets:save',
  presetsRemove: 'lyra:presets:remove',
  beforeClose: 'lyra:window:before-close',
  readyToClose: 'lyra:window:ready-to-close',
  exportRzlrc: 'lyra:export:rzlrc',
  queueState: 'lyra:queue:state',
  queueAdd: 'lyra:queue:add',
  queueAddProjects: 'lyra:queue:add-projects',
  queueRemove: 'lyra:queue:remove',
  queueMove: 'lyra:queue:move',
  queueRetry: 'lyra:queue:retry',
  queueCancel: 'lyra:queue:cancel',
  queueStart: 'lyra:queue:start',
  queuePause: 'lyra:queue:pause',
  queueClearFinished: 'lyra:queue:clear-finished',
  queueReveal: 'lyra:queue:reveal',
  /** main → every editor. */
  queueChanged: 'lyra:queue:changed',
  /** main → every editor. */
  queueProgress: 'lyra:queue:progress',
  /** Export window → main. */
  exportProgress: 'lyra:export:progress',
  // Between main and the export window only.
  exportJob: 'lyra:export:job',
  exportSpawned: 'lyra:export:spawned',
  exportFinished: 'lyra:export:finished',
  exportAbort: 'lyra:export:abort',
  logError: 'lyra:log:error',
  helpInfo: 'lyra:help:info',
  helpReport: 'lyra:help:report',
  helpOpenLogFolder: 'lyra:help:open-log-folder',
  /** Main → editor: the macOS Help menu asks for a dialog. */
  helpShow: 'lyra:help:show',
  updateNotice: 'lyra:update:notice',
  updateDismiss: 'lyra:update:dismiss',
  updateSetEnabled: 'lyra:update:set-enabled',
  /** Main → editors: the notice to show changed (a check found a release, or it was dismissed). */
  updateChanged: 'lyra:update:changed',
} as const;

/** Where a project is. */
export interface ProjectPlace {
  /** The project folder. */
  folder: string;
  /** Folder name, e.g. "My Song.lyra". */
  name: string;
  /** The folder it is in, for showing ("~/Karaoke/Projects"). */
  location: string;
}

export interface OpenedProject extends ProjectPlace {
  /**
   * This opening of the project. Saves name it, so a save meant for a project the window has
   * since closed fails instead of writing into the project open now.
   */
  id: string;
  /** project.json as stored; the renderer parses (and migrates) it with @lyra/core. */
  projectJson: string;
  /** project.json was damaged and the previous save was loaded instead. */
  recoveredFromBackup: boolean;
}

/** A recently opened project, as the start screen lists it. */
export interface RecentProject {
  /** Absolute path of the project folder. */
  folder: string;
  title: string;
  artist: string;
  /** Length of the song, or null before one is imported. */
  durationMs: number | null;
  syllables: number;
  /** Syllables with a start time. */
  timed: number;
  /** When project.json was last written (ms since the epoch). */
  editedAt: number;
}

/** Per-machine preferences, stored by main in userData/settings.json. */
export interface AppSettings {
  /** Tap delay measured by calibration (reaction time + unaccounted latency), at rate 1. */
  calibrationMs: number;
  /** Rubber Band engine for slowed-down playback: 'finer' (R3) sounds better, 'faster' (R2) costs less CPU. */
  stretchEngine: 'finer' | 'faster';
  /** Automatic timing on the GPU when it works ('auto'), or always on the CPU. */
  mlProvider: 'auto' | 'cpu';
  /** The video settings used last. */
  export: VideoSettings;
  /** Playback volume in the editor, 0–1 as the slider shows it (exports aren't affected). */
  volume: number;
  /** Playback muted, keeping `volume` for when it's unmuted. */
  muted: boolean;
  /**
   * What the editor plays of a project with stems: from the instrumental alone (−1) through the song as it is
   * (0) to the vocals alone (1).
   */
  balance: number;
  /** Look for a newer release on GitHub when the app starts, at most once a day. */
  checkForUpdates: boolean;
  /** The last check that got an answer: when (ms since 1970), and the newest release then, if there was one. */
  updateCheck: { at: number; latest: UpdateNotice | null } | null;
  /** The version whose notice the user dismissed. */
  dismissedUpdate: string | null;
  /** How the syllable fine-tune view plays its loop. */
  fineTune: FineTuneSettings;
}

export interface FineTuneSettings {
  /** How much of the song the loop plays before and after the syllable (ms). */
  preRollMs: number;
  postRollMs: number;
  /** Playback speed while fine-tuning; the editor's own speed comes back afterwards. */
  rate: number;
  /** Listen to the vocal stem, where the project has one, or to the song. */
  listen: 'vocals' | 'original';
}

/** A release newer than this copy of the app. */
export interface UpdateNotice {
  version: string;
  /** Its page on GitHub, with the downloads. */
  url: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  calibrationMs: 0,
  stretchEngine: 'finer',
  mlProvider: 'auto',
  export: DEFAULT_VIDEO_SETTINGS,
  volume: 1,
  muted: false,
  balance: 0,
  checkForUpdates: true,
  updateCheck: null,
  dismissedUpdate: null,
  fineTune: { preRollMs: 1000, postRollMs: 1000, rate: 0.5, listen: 'vocals' },
};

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

export type AlignResult =
  { ok: true; segments: SegmentResult[] } | { ok: false; cancelled: boolean; error: string };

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
  /** Title and artist from the file's tags, where it has them. */
  tags: { title?: string; artist?: string };
}

/** A picture or video copied into the project to show behind the lyrics. */
export type ImportedBackground = { kind: 'image'; media: ImageRef } | { kind: 'video'; media: VideoRef };

/** The files of a YouTube Movie Maker project, by what they are for. */
export type YtmmRole = 'song' | 'instrumental' | 'vocals' | 'background' | 'lyrics';

export interface YtmmFileReport {
  role: YtmmRole;
  /** The file name the project names, or null if it names none. */
  name: string | null;
  found: boolean;
  /** Why a file that was found couldn't be used. */
  error?: string;
}

/** What importing a YouTube Movie Maker project brought in. */
export interface YtmmImportReport {
  files: YtmmFileReport[];
  /** What reading the lyrics found, if there were any. */
  lyrics: (RzlrcReport & { lines: number }) | null;
}

export interface YtmmImport {
  opened: OpenedProject;
  report: YtmmImportReport;
}

/** A picked .rzlrc, decoded. */
export interface RzlrcFile {
  name: string;
  xml: string;
}

export type RzlrcExportResult = { ok: true; path: string; skipped: number } | { ok: false; cancelled: true };

/** This copy of the app and the computer it runs on, as About and problem reports show them. */
export interface AppInfo {
  version: string;
  /** E.g. "Windows 11 Pro (10.0.22631) x64", "macOS 15.1.0 arm64". */
  os: string;
}

/** What "Report a problem…" puts into a new GitHub issue, shown before the browser opens it. */
export interface ProblemReport extends AppInfo {
  /** Where automatic timing ran last ("webgpu", "cpu"), or that it hasn't run since the app started. */
  provider: string;
  /** The log's last lines, the home folder written as ~, as many as fit into the URL. */
  logs: string;
  /** The new-issue page with the bug form filled in. */
  url: string;
}

/** The dialogs the macOS Help menu opens. */
export type HelpDialog = 'report';

export interface LyraApi {
  readonly productName: string;
  readonly versions: { readonly electron: string; readonly chrome: string; readonly node: string };
  readonly project: {
    /** Creates an untitled project in the folder used last for projects; the wizard names and places it. */
    create(): Promise<OpenedProject>;
    /**
     * Asks for a YouTube Movie Maker project (.rzmmpj, as KaddaOKTools makes them) and creates a
     * project from it in the folder used last for projects: its song, stems, background and lyrics,
     * as far as they are found. Null if cancelled.
     */
    importYtmm(): Promise<YtmmImport | null>;
    /** Asks for a YouTube Movie Maker lyrics file (.rzlrc) and returns its text. Null if cancelled. */
    readRzlrc(): Promise<RzlrcFile | null>;
    /** Asks for a project folder to open. Null if cancelled. */
    open(): Promise<OpenedProject | null>;
    /** The projects opened most recently, newest first. */
    recent(): Promise<RecentProject[]>;
    /** Opens a project of the recent list. */
    openRecent(folder: string): Promise<OpenedProject>;
    /** Closes this window's project; its files can't be read or saved through the window any more. */
    close(): Promise<void>;
    /** Asks for the folder to keep this window's project in and moves it there. Null if cancelled. */
    chooseLocation(): Promise<ProjectPlace | null>;
    /** Renames this window's project folder after its saved artist and title ("Artist - Title.lyra"). */
    place(): Promise<ProjectPlace>;
    /** Atomically replaces project.json of this window's project, if it is still the one opened as `id`. */
    save(id: string, projectJson: string): Promise<void>;
  };
  readonly audio: {
    /** Asks for an audio/video file, copies it into media/ and decodes it. Null if cancelled. */
    import(): Promise<LoadedAudio | null>;
    /** Decodes (or loads from cache/) a file already in the project. */
    load(path: string): Promise<LoadedAudio>;
    /** Asks for a stem and copies it into stems/ (not decoded for playback). Null if cancelled. */
    importStem(kind: StemKind): Promise<MediaRef | null>;
    /** A thumbnail waveform of a file in the project: levels 0–1, loudest = 1. */
    overview(path: string): Promise<number[]>;
  };
  readonly background: {
    /** Asks for a picture or a video, copies it into media/ and reads its size and length. Null if cancelled. */
    import(kind: ImportedBackground['kind']): Promise<ImportedBackground | null>;
    /**
     * A lyra-media:// URL to show a background file of the project in the preview: the picture, or
     * a smaller copy of the video, made in cache/ the first time (which can take a while).
     */
    preview(kind: ImportedBackground['kind'], path: string): Promise<string>;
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
  /** The user's own style presets (the built-in ones come with @lyra/core). */
  readonly presets: {
    /** By name. */
    list(): Promise<NamedPreset[]>;
    /** Saves a preset under its name, replacing the one with that name if there is one. */
    save(preset: Preset): Promise<NamedPreset>;
    remove(id: string): Promise<void>;
  };
  readonly export: {
    /**
     * Asks where to save, then writes the timed lines of `projectJson` as YouTube Movie Maker lyrics
     * (.rzlrc). Lines that aren't fully timed are left out and counted.
     */
    rzlrc(projectJson: string): Promise<RzlrcExportResult>;
  };
  /**
   * Videos rendered one after another in the background, from the project as last saved when its
   * turn comes. The list outlives a restart; it comes back paused.
   */
  readonly queue: {
    state(): Promise<QueueState>;
    /**
     * Asks where to save, then queues the window's project. False when the dialog was cancelled. It
     * renders at once unless another render runs or the queue is paused.
     */
    add(options: ExportOptions): Promise<boolean>;
    /**
     * Asks for project folders, then for a folder to save their videos to, and queues them, each with
     * its instrumental if it has one. Null when a dialog was cancelled.
     */
    addProjects(settings: VideoSettings): Promise<QueueAddProjectsResult | null>;
    /** Not while it renders: cancel it first. */
    remove(id: string): Promise<void>;
    /** Moves a waiting render up (-1) or down (1) among the waiting ones. */
    move(id: string, delta: -1 | 1): Promise<void>;
    /** A failed or cancelled render waits again. */
    retry(id: string): Promise<void>;
    cancel(id: string): Promise<void>;
    start(): Promise<void>;
    /** The running render finishes; the next waits for start(). */
    pause(): Promise<void>;
    /** Removes the finished, failed and cancelled renders from the list. */
    clearFinished(): Promise<void>;
    /** Shows a finished video in the file manager. */
    reveal(id: string): Promise<void>;
    /** Sets the listener for every change, replacing the previous one. */
    onChanged(listener: (state: QueueState) => void): void;
    /** Sets the progress listener, replacing the previous one. */
    onProgress(listener: (progress: QueueProgress) => void): void;
  };
  readonly log: {
    /** Adds a renderer error to the log file (capped in length and rate). */
    error(message: string): Promise<void>;
  };
  readonly help: {
    info(): Promise<AppInfo>;
    report(): Promise<ProblemReport>;
    openLogFolder(): Promise<void>;
    /** Sets the listener for the macOS Help menu's dialogs, replacing the previous one. */
    onShow(listener: (dialog: HelpDialog) => void): void;
  };
  readonly update: {
    /** The newer release to tell the user about, if any. */
    notice(): Promise<UpdateNotice | null>;
    /** Hides the notice for that version, in every window and for good. */
    dismiss(version: string): Promise<void>;
    /** Turns the check on start on or off; turning it on checks right away (at most once a day). */
    setEnabled(on: boolean): Promise<void>;
    /** Sets the listener for notice changes, replacing the previous one. */
    onChange(listener: (notice: UpdateNotice | null) => void): void;
  };
  /** True when launched by the e2e tests (LYRA_TEST=1). */
  readonly testMode: boolean;
  /**
   * Runs `flush` when the window is about to close, then lets it close. Main waits at most a few
   * seconds, so pending autosaves must be quick.
   */
  onBeforeClose(flush: () => Promise<void>): void;
}
