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
/**
 * H.264 plays everywhere. H.265 and AV1 make smaller files over a video background: H.265 the
 * smallest, for most TVs and Apple devices; AV1 for newer devices.
 */
export const EXPORT_CODECS = ['h264', 'h265', 'av1'] as const;
export type ExportCodec = (typeof EXPORT_CODECS)[number];
export const CODEC_NAMES: Record<ExportCodec, string> = { h264: 'H.264', h265: 'H.265', av1: 'AV1' };

/** The settings that don't depend on the project; remembered between exports. */
export interface VideoSettings {
  resolution: ExportResolution;
  fps: ExportFps;
  quality: ExportQuality;
  codec: ExportCodec;
}

export interface ExportOptions extends VideoSettings {
  /** Which track to put under the video; 'instrumental' needs project.audio.instrumental. */
  audio: 'original' | 'instrumental';
}

export const DEFAULT_VIDEO_SETTINGS: VideoSettings = { resolution: '1080p', fps: 30, quality: 'standard', codec: 'h264' };

/** Valid video settings from untrusted input, or null. Settings saved before there was a choice are H.264. */
export function parseVideoSettings(value: unknown): VideoSettings | null {
  const { resolution, fps, quality, codec = 'h264' } = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;

  if (typeof resolution !== 'string' || !Object.hasOwn(EXPORT_RESOLUTIONS, resolution)) return null;

  if (!EXPORT_FPS.includes(fps as never) || !EXPORT_QUALITIES.includes(quality as never) || !EXPORT_CODECS.includes(codec as never)) {
    return null;
  }

  return {
    resolution: resolution as ExportResolution,
    fps: fps as ExportFps,
    quality: quality as ExportQuality,
    codec: codec as ExportCodec,
  };
}

/** Valid export options from untrusted input, or null. */
export function parseExportOptions(value: unknown): ExportOptions | null {
  const settings = parseVideoSettings(value);
  const audio = (value as { audio?: unknown }).audio;

  return settings && (audio === 'original' || audio === 'instrumental') ? { ...settings, audio } : null;
}

/**
 * How a video is encoded: the encoder and its speed preset, its quality target (crf), a bitrate it
 * never goes above, and the audio bitrate.
 */
export interface ExportEncoding {
  encoder: 'libx264' | 'libx265' | 'libsvtav1';
  preset: string;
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
const QUALITY_ENCODING: Record<ExportQuality, { capFactor: number; audioKbps: number }> = {
  small: { capFactor: 0.5, audioKbps: 128 },
  standard: { capFactor: 1, audioKbps: 192 },
  high: { capFactor: 2, audioKbps: 256 },
};
/**
 * x264, x265 and SVT-AV1 on their own crf scales, matched on real footage: a dimmed web video
 * enlarged to 1440p under lyrics, by VMAF as is and brightened (so detail lost in the dark counts),
 * and by eye. For the same quality H.265 needed about 60 % of H.264's bitrate and AV1 about 75 %, so
 * their caps are 70 % and 80 % of H.264's.
 */
const CODEC_ENCODING: Record<
  ExportCodec,
  { encoder: ExportEncoding['encoder']; preset: string; crf: Record<ExportQuality, number>; capFactor: number }
> = {
  h264: { encoder: 'libx264', preset: 'medium', crf: { small: 23, standard: 18, high: 16 }, capFactor: 1 },
  h265: { encoder: 'libx265', preset: 'medium', crf: { small: 22, standard: 17, high: 15 }, capFactor: 0.7 },
  av1: { encoder: 'libsvtav1', preset: '8', crf: { small: 42, standard: 28, high: 22 }, capFactor: 0.8 },
};

export function exportEncoding({ resolution, fps, quality, codec }: VideoSettings): ExportEncoding {
  const { capFactor, audioKbps } = QUALITY_ENCODING[quality];
  const { encoder, preset, crf, capFactor: codecFactor } = CODEC_ENCODING[codec];
  const maxrateKbps = Math.round(STANDARD_CAP_KBPS[resolution] * capFactor * codecFactor * (fps > 30 ? 1.5 : 1));

  return { encoder, preset, crf: crf[quality], maxrateKbps, bufsizeKbps: maxrateKbps * 2, audioKbps };
}

/**
 * The largest file an export can make: the capped video (the rate buffer lets it go over the cap by
 * at most its size in all), the audio, and a little for the container.
 */
export function maxExportBytes(settings: VideoSettings, durationMs: number): number {
  const { maxrateKbps, bufsizeKbps, audioKbps } = exportEncoding(settings);
  const kbits = (maxrateKbps + audioKbps) * (durationMs / 1000) + bufsizeKbps;

  return Math.ceil(((kbits * 1000) / 8) * 1.01);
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
