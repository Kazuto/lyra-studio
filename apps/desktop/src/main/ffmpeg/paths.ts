import { app } from 'electron';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export type FfmpegTool = 'ffmpeg' | 'ffprobe';

/**
 * Bundled ffmpeg: resources/bin/ in packaged builds, apps/desktop/resources/bin/<platform>-<arch>/
 * in development (see scripts/fetch-ffmpeg.mjs). LYRA_FFMPEG_DIR overrides both.
 */
export function ffmpegPath(tool: FfmpegTool): string {
  const exe = process.platform === 'win32' ? `${tool}.exe` : tool;
  const dir =
    process.env['LYRA_FFMPEG_DIR'] ??
    (app.isPackaged
      ? join(process.resourcesPath, 'bin')
      : // out/main/index.js → apps/desktop/resources/bin/<platform>-<arch>
        join(__dirname, '..', '..', 'resources', 'bin', `${process.platform}-${process.arch}`));
  const path = join(dir, exe);

  if (!existsSync(path)) {
    throw new Error(`${tool} not found at ${path}. Run \`node scripts/fetch-ffmpeg.mjs\` (development builds).`);
  }

  return path;
}
