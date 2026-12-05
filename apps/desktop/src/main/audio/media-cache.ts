// Decoded PCM and peaks live in <project>/cache/, keyed by the source's size and mtime, so a
// replaced file is re-decoded and a deleted cache/ simply regenerates.
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { MediaRef } from '@lyra/core';
import { AUDIO_CHANNELS, AUDIO_SAMPLE_RATE } from '../../shared/audio-format';
import { decodeMonoSamples, decodeToPcm, probeAudio, type ProbeResult } from '../ffmpeg/decode';
import { resolveInProject } from '../project-store';
import { overviewBars } from './overview';

export interface CachedAudio {
  media: MediaRef;
  frames: number;
  /** Project-relative POSIX paths. */
  pcmPath: string;
  peaksPath: string;
  tags: ProbeResult['tags'];
}

const OVERVIEW_BARS = 72;
/** Enough to follow the loudness; the thumbnail has far fewer bars than this has samples. */
const OVERVIEW_SAMPLE_RATE = 8000;
const MAX_OVERVIEWS = 50;
const overviews = new Map<string, Promise<number[]>>();

/** A thumbnail waveform of `file`, kept in memory per version of the file (size and mtime). */
export async function overviewOf(file: string): Promise<number[]> {
  const { size, mtimeMs } = await stat(file);
  const key = `${file}\0${size}\0${mtimeMs}`;
  let job = overviews.get(key);

  if (!job) {
    job = decodeMonoSamples(file, OVERVIEW_SAMPLE_RATE).then((samples) => overviewBars(samples, OVERVIEW_BARS));
    job.catch(() => overviews.delete(key));
    overviews.set(key, job);

    // Oldest first: Maps keep insertion order.
    if (overviews.size > MAX_OVERVIEWS) overviews.delete(overviews.keys().next().value!);
  }

  return job;
}

const inFlight = new Map<string, Promise<CachedAudio>>();

export function ensureDecoded(folder: string, mediaPath: string): Promise<CachedAudio> {
  const key = `${folder}\0${mediaPath}`;
  let job = inFlight.get(key);

  if (!job) {
    job = decodeCached(folder, mediaPath).finally(() => inFlight.delete(key));
    inFlight.set(key, job);
  }

  return job;
}

async function decodeCached(folder: string, mediaPath: string): Promise<CachedAudio> {
  const source = resolveInProject(folder, mediaPath);
  const { size, mtimeMs } = await stat(source);
  const prefix = mediaPath.replace(/[^\p{L}\p{N}._-]+/gu, '_');
  const stem = `${prefix}.${size}-${Math.floor(mtimeMs)}.${AUDIO_SAMPLE_RATE}`;
  const pcmPath = `cache/${stem}.pcm`;
  const peaksPath = `cache/${stem}.peaks`;
  const cacheDir = join(folder, 'cache');

  await mkdir(cacheDir, { recursive: true });
  const probe = await probeAudio(source);

  const pcmFile = join(folder, pcmPath);
  const peaksFile = join(folder, peaksPath);
  let frames: number;

  try {
    const [pcm] = await Promise.all([stat(pcmFile), stat(peaksFile)]);

    frames = pcm.size / (4 * AUDIO_CHANNELS);
  } catch {
    const tmp = `${pcmFile}.tmp`;
    const decoded = await decodeToPcm(source, tmp);

    await writeFile(`${peaksFile}.tmp`, new Uint8Array(decoded.peaks.buffer));
    await rename(`${peaksFile}.tmp`, peaksFile);
    await rename(tmp, pcmFile);
    frames = decoded.frames;
    await removeStale(cacheDir, `${prefix}.`, stem);
  }

  return {
    media: {
      path: mediaPath,
      durationMs: Math.round((frames / AUDIO_SAMPLE_RATE) * 1000),
      sampleRate: probe.sampleRate,
      channels: probe.channels,
    },
    frames,
    pcmPath,
    peaksPath,
    tags: probe.tags,
  };
}

/** Drops cache files from older versions of the same source file. */
export async function removeStale(cacheDir: string, prefix: string, keepStem: string): Promise<void> {
  for (const name of await readdir(cacheDir)) {
    if (name.startsWith(prefix) && !name.startsWith(`${keepStem}.`)) await rm(join(cacheDir, name), { force: true });
  }
}
