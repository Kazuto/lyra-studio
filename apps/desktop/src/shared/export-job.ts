// Export settings, the job main hands to the hidden export window, and that window's API.

export const EXPORT_RESOLUTIONS = {
  '720p': { width: 1280, height: 720, label: '720p' },
  '1080p': { width: 1920, height: 1080, label: '1080p' },
  '1440p': { width: 2560, height: 1440, label: '1440p' },
  '2160p': { width: 3840, height: 2160, label: '4K' },
} as const;
export type ExportResolution = keyof typeof EXPORT_RESOLUTIONS;
export const EXPORT_FPS = [25, 30, 60] as const;
export type ExportFps = (typeof EXPORT_FPS)[number];
export const EXPORT_QUALITIES = ['small', 'standard', 'high'] as const;
export type ExportQuality = (typeof EXPORT_QUALITIES)[number];
export const QUALITY_NAMES: Record<ExportQuality, string> = { small: 'Small', standard: 'Standard', high: 'High' };

/** The settings that don't depend on the project; remembered between exports. */
export interface VideoSettings {
  resolution: ExportResolution;
  fps: ExportFps;
  quality: ExportQuality;
}

export interface ExportOptions extends VideoSettings {
  /** Which track to put under the video; 'instrumental' needs project.audio.instrumental. */
  audio: 'original' | 'instrumental';
}

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = { resolution: '1080p', fps: 30, quality: 'standard' };

/** Valid video settings from untrusted input, or null. */
export function parseVideoSettings(value: unknown): VideoSettings | null {
  const { resolution, fps, quality } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;

  if (typeof resolution !== 'string' || !Object.hasOwn(EXPORT_RESOLUTIONS, resolution)) return null;

  if (!EXPORT_FPS.includes(fps as never) || !EXPORT_QUALITIES.includes(quality as never)) return null;

  return { resolution: resolution as ExportResolution, fps: fps as ExportFps, quality: quality as ExportQuality };
}

/** Valid export options from untrusted input, or null. */
export function parseExportOptions(value: unknown): ExportOptions | null {
  const settings = parseVideoSettings(value);
  const audio = (value as { audio?: unknown }).audio;

  return settings && (audio === 'original' || audio === 'instrumental') ? { ...settings, audio } : null;
}

/** How a video is encoded: x264's quality target, a bitrate it never goes above, and the audio bitrate. */
export interface ExportEncoding {
  crf: number;
  maxrateKbps: number;
  bufsizeKbps: number;
  audioKbps: number;
}

/**
 * The video bitrate cap at 25 or 30 fps (kbit/s): YouTube's recommended upload rates for SDR video.
 * Plain lyrics on a color stay far below it; the cap matters for busy video backgrounds.
 */
const STANDARD_CAP_KBPS: Record<ExportResolution, number> = { '720p': 5000, '1080p': 8000, '1440p': 16_000, '2160p': 40_000 };
const QUALITY_ENCODING: Record<ExportQuality, { crf: number; capFactor: number; audioKbps: number }> = {
  small: { crf: 23, capFactor: 0.5, audioKbps: 128 },
  standard: { crf: 18, capFactor: 1, audioKbps: 192 },
  high: { crf: 16, capFactor: 2, audioKbps: 256 },
};

export function exportEncoding({ resolution, fps, quality }: VideoSettings): ExportEncoding {
  const { crf, capFactor, audioKbps } = QUALITY_ENCODING[quality];
  const maxrateKbps = STANDARD_CAP_KBPS[resolution] * capFactor * (fps > 30 ? 1.5 : 1);

  return { crf, maxrateKbps, bufsizeKbps: maxrateKbps * 2, audioKbps };
}

/** The largest file an export can make: the capped video and the audio, plus a little for the container. */
export function maxExportBytes(settings: VideoSettings, durationMs: number): number {
  const { maxrateKbps, audioKbps } = exportEncoding(settings);

  return Math.ceil((((maxrateKbps + audioKbps) * 1000) / 8) * (durationMs / 1000) * 1.01);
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
