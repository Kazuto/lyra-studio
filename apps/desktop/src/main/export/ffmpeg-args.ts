import type { ExportEncoding } from '../../shared/export-job';

/** What the lyrics are drawn over: a color (#rrggbb), or a picture or video file, dimmed by `dim` (0–1). */
export type ExportBackground =
  | { kind: 'color'; color: string }
  | { kind: 'image' | 'video'; path: string; dim: number };

export interface ExportArgsInput {
  width: number;
  height: number;
  fps: number;
  frames: number;
  background: ExportBackground;
  audioPath: string;
  outPath: string;
  encoding: ExportEncoding;
}

/**
 * ffmpeg arguments for an export: the background, the RGBA overlay frames from stdin, and the song.
 * A picture or video fills the frame (scaled up and cropped, as object-fit: cover in the preview)
 * and a video loops. The overlay is blended in RGB (overlay=format=gbrp) and converted to YUV once,
 * with BT.709 coefficients; ffmpeg's defaults would convert with BT.601 and shift colors. The tags
 * are set on the frames (setparams): ffmpeg 7+ takes them from there and ignores -color_primaries etc.
 * The encoder (x264, x265 or SVT-AV1) aims at a constant quality (crf) and never goes above maxrate,
 * so the file has a known limit.
 */
/**
 * What one encoder needs besides the common options. x265 logs past ffmpeg's -loglevel, and Apple's
 * players only take H.265 tagged hvc1 (ffmpeg's default is hev1). SVT-AV1 otherwise goes over
 * maxrate by up to half on a background it can't compress, and smooths away the detail of flat and
 * dark areas, as in a dimmed video: it is tuned for the eye (tune=0) and gives those areas more bits
 * (variance boost, luminance bias).
 */
const ENCODER_ARGS: Record<ExportEncoding['encoder'], string[]> = {
  libx264: [],
  libx265: ['-x265-params', 'log-level=error', '-tag:v', 'hvc1'],
  libsvtav1: ['-svtav1-params', 'mbr-overshoot-pct=0:tune=0:enable-variance-boost=1:luminance-qp-bias=50'],
};

export function buildExportArgs(o: ExportArgsInput): string[] {
  const size = `${o.width}x${o.height}`;
  const seconds = (o.frames / o.fps).toFixed(6);
  const { encoder, preset, crf, maxrateKbps, bufsizeKbps, audioKbps } = o.encoding;

  return [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    ...backgroundInput(o.background, size, o.fps, seconds),
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', size, '-r', String(o.fps), '-i', 'pipe:0',
    '-i', o.audioPath,
    '-filter_complex',
    `${backgroundFilter(o)}overlay=format=gbrp:eof_action=pass,scale=out_color_matrix=bt709:out_range=tv,` +
      'format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv[v]',
    '-map', '[v]', '-map', '2:a:0',
    '-c:v', encoder, '-preset', preset, '-crf', String(crf),
    '-maxrate', `${maxrateKbps}k`, '-bufsize', `${bufsizeKbps}k`,
    ...ENCODER_ARGS[encoder],
    '-c:a', 'aac', '-b:a', `${audioKbps}k`,
    '-t', seconds,
    '-movflags', '+faststart',
    '-f', 'mp4', o.outPath,
  ];
}

function backgroundInput(background: ExportBackground, size: string, fps: number, seconds: string): string[] {
  switch (background.kind) {
    case 'color':
      return ['-f', 'lavfi', '-i', `color=c=0x${background.color.slice(1, 7)}:s=${size}:r=${fps}:d=${seconds}`];
    case 'image':
      return ['-loop', '1', '-framerate', String(fps), '-i', background.path];
    case 'video':
      return ['-stream_loop', '-1', '-i', background.path];
  }
}

/** The filter graph up to the overlay, which takes the background and the overlay frames. */
function backgroundFilter({ background, width, height, fps }: ExportArgsInput): string {
  if (background.kind === 'color') return '[0:v][1:v]';

  const keep = (1 - background.dim).toFixed(4);
  const dim = background.dim > 0 ? `,colorchannelmixer=rr=${keep}:gg=${keep}:bb=${keep}` : '';

  return (
    `[0:v]setpts=PTS-STARTPTS,fps=${fps},` +
    `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height},setsar=1,` +
    `format=gbrp${dim}[bg];[bg][1:v]`
  );
}

/** Frames needed to cover `durationMs` at `fps`. */
export function frameCount(durationMs: number, fps: number): number {
  return Math.ceil((durationMs / 1000) * fps);
}
