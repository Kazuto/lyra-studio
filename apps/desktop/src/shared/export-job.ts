// Export settings, the job main hands to the hidden export window, and that window's API.

export const EXPORT_RESOLUTIONS = { '720p': { width: 1280, height: 720 }, '1080p': { width: 1920, height: 1080 } } as const;
export type ExportResolution = keyof typeof EXPORT_RESOLUTIONS;
export const EXPORT_FPS = [25, 30, 60] as const;
export type ExportFps = (typeof EXPORT_FPS)[number];

export interface ExportOptions {
  resolution: ExportResolution;
  fps: ExportFps;
  /** Which track to put under the video; 'instrumental' needs project.audio.instrumental. */
  audio: 'original' | 'instrumental';
}

/** What the export page needs to render frames. */
export interface RenderJob {
  projectJson: string;
  width: number;
  height: number;
  fps: number;
  frames: number;
}

/** The full job, seen only by the export window's preload: the page never sees the command line. */
export interface ExportJob extends RenderJob {
  ffmpeg: string;
  /** ffmpeg arguments; the overlay frames go to its stdin. */
  args: string[];
}

export interface ExportProgress {
  frame: number;
  frames: number;
  /** Frames per second achieved so far. */
  speedFps: number;
}

export type ExportOutcome = { ok: true } | { ok: false; cancelled: boolean; error?: string };

export type ExportResult = { ok: true; path: string; seconds: number } | { ok: false; cancelled: boolean; error?: string };

/** `window.lyraExport` in the export window. */
export interface ExportWindowApi {
  job(): Promise<RenderJob>;
  /**
   * Queues one RGBA frame (straight alpha, width × height × 4 bytes) for ffmpeg. Resolves once there
   * is room for the next; rejects if the export was cancelled or ffmpeg failed.
   */
  writeFrame(rgba: Uint8ClampedArray): Promise<void>;
  /** All frames written: closes ffmpeg's input and reports the outcome to main. */
  finish(): Promise<void>;
  /** Rendering failed: stops ffmpeg and reports the error. */
  fail(message: string): void;
}
