// Pictures and videos behind the lyrics: reading their size and length, and the small copy of a
// video the preview plays. The export uses the original file.
import { execFile } from 'node:child_process';
import { mkdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { removeStale } from './audio/media-cache';
import { ffmpegPath } from './ffmpeg/paths';
import { resolveInProject } from './project-store';

const execFileAsync = promisify(execFile);

export const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'];
export const VIDEO_EXTENSIONS = ['mp4', 'm4v', 'mov', 'mkv', 'webm'];

/** Wide enough for the preview; the export scales the original. */
const PREVIEW_WIDTH = 960;
const PREVIEW_FPS = 30;

export interface VisualProbe {
  width: number;
  height: number;
  /** Null for a picture, or a video that doesn't state its length. */
  durationMs: number | null;
}

/** Size (as shown, after rotation) and length of the first video stream; throws if there is none. */
export async function probeVisual(input: string): Promise<VisualProbe> {
  const { stdout } = await execFileAsync(ffmpegPath('ffprobe'), [
    '-v', 'error',
    '-select_streams', 'v:0',
    '-show_entries', 'stream=width,height:stream_side_data=rotation:format=duration',
    '-of', 'json',
    input,
  ]);
  const info = JSON.parse(stdout) as {
    streams?: { width?: number; height?: number; side_data_list?: { rotation?: number }[] }[];
    format?: { duration?: string };
  };
  const stream = info.streams?.[0];

  if (!stream?.width || !stream.height) throw new Error('The file has no picture.');

  // Phones store portrait videos as landscape with a rotation; ffmpeg and the preview turn them upright.
  const rotation = stream.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0;
  const turned = Math.abs(rotation) % 180 === 90;
  const seconds = Number(info.format?.duration);

  return {
    width: turned ? stream.height : stream.width,
    height: turned ? stream.width : stream.height,
    durationMs: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null,
  };
}

const inFlight = new Map<string, Promise<string>>();

/**
 * A copy of the project's video `mediaPath` for the preview (project-relative, in cache/): smaller,
 * without sound and with a keyframe every second, so the preview can seek in it quickly. Made once
 * per version of the file (size and mtime).
 */
export function ensurePreviewVideo(folder: string, mediaPath: string): Promise<string> {
  const key = `${folder}\0${mediaPath}`;
  let job = inFlight.get(key);

  if (!job) {
    job = previewVideo(folder, mediaPath).finally(() => inFlight.delete(key));
    inFlight.set(key, job);
  }

  return job;
}

async function previewVideo(folder: string, mediaPath: string): Promise<string> {
  const source = resolveInProject(folder, mediaPath);
  const { size, mtimeMs } = await stat(source);
  // Not the audio cache's `media_…` names, so neither cleans up the other's files.
  const prefix = `preview-${mediaPath.replace(/[^\p{L}\p{N}._-]+/gu, '_')}`;
  const stem = `${prefix}.${size}-${Math.floor(mtimeMs)}`;
  const previewPath = `cache/${stem}.mp4`;
  const file = join(folder, previewPath);

  try {
    await stat(file);

    return previewPath;
  } catch {
    // Not made yet.
  }

  const cacheDir = join(folder, 'cache');
  const tmp = `${file}.tmp`;

  await mkdir(cacheDir, { recursive: true });

  try {
    await execFileAsync(ffmpegPath('ffmpeg'), [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-y',
      '-i', source,
      '-map', '0:v:0', '-an', '-sn', '-dn',
      '-vf', `fps=${PREVIEW_FPS},scale=w='min(${PREVIEW_WIDTH},trunc(iw/2)*2)':h=-2,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26',
      '-g', String(PREVIEW_FPS), '-sc_threshold', '0',
      '-movflags', '+faststart',
      '-f', 'mp4', tmp,
    ]);
  } catch (error) {
    await rm(tmp, { force: true });
    const stderr = (error as { stderr?: string }).stderr?.trim();

    throw new Error(`The video could not be prepared for the preview${stderr ? `: ${stderr}` : '.'}`);
  }

  await rename(tmp, file);
  await removeStale(cacheDir, `${prefix}.`, stem);

  return previewPath;
}
