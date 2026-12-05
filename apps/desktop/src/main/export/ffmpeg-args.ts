export interface ExportArgsInput {
  width: number;
  height: number;
  fps: number;
  frames: number;
  /** #rrggbb */
  backgroundColor: string;
  audioPath: string;
  outPath: string;
  crf?: number;
}

/**
 * ffmpeg arguments for an export: a solid background, the RGBA overlay frames from stdin, and the
 * song. The overlay is blended in RGB (overlay=format=gbrp) and converted to YUV once, with BT.709
 * coefficients; ffmpeg's defaults would convert with BT.601 and shift colors. The tags are set on
 * the frames (setparams): ffmpeg 7+ takes them from there and ignores -color_primaries etc.
 */
export function buildExportArgs(o: ExportArgsInput): string[] {
  const size = `${o.width}x${o.height}`;
  const seconds = (o.frames / o.fps).toFixed(6);
  const color = `0x${o.backgroundColor.slice(1, 7)}`;

  return [
    '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
    '-f', 'lavfi', '-i', `color=c=${color}:s=${size}:r=${o.fps}:d=${seconds}`,
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', size, '-r', String(o.fps), '-i', 'pipe:0',
    '-i', o.audioPath,
    '-filter_complex',
    '[0:v][1:v]overlay=format=gbrp:eof_action=pass,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,' +
      'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv[v]',
    '-map', '[v]', '-map', '2:a:0',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(o.crf ?? 18),
    '-c:a', 'aac', '-b:a', '192k',
    '-t', seconds,
    '-movflags', '+faststart',
    '-f', 'mp4', o.outPath,
  ];
}

/** Frames needed to cover `durationMs` at `fps`. */
export function frameCount(durationMs: number, fps: number): number {
  return Math.ceil((durationMs / 1000) * fps);
}
