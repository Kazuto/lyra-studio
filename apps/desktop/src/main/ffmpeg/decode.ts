import { spawn, execFile } from 'node:child_process';
import { createWriteStream } from 'node:fs';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { AUDIO_CHANNELS, AUDIO_SAMPLE_RATE } from '../../shared/audio-format';
import { PeakAccumulator } from '../audio/peaks';
import { ffmpegPath } from './paths';

const execFileAsync = promisify(execFile);

export interface ProbeResult {
  sampleRate: number;
  channels: number;
  /** Container duration, if the file states one. */
  durationMs: number | null;
  /** Title and artist from the file's tags, where it has them. */
  tags: { title?: string; artist?: string };
}

type Tags = Record<string, string | undefined>;

/** Sample rate, channel count, duration and tags of the first audio stream; throws if there is none. */
export async function probeAudio(input: string): Promise<ProbeResult> {
  const { stdout } = await execFileAsync(ffmpegPath('ffprobe'), [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'stream=sample_rate,channels:stream_tags:format=duration:format_tags',
    '-of', 'json',
    input,
  ]);
  const info = JSON.parse(stdout) as {
    streams?: { sample_rate?: string; channels?: number; tags?: Tags }[];
    format?: { duration?: string; tags?: Tags };
  };
  const stream = info.streams?.[0];

  if (!stream?.sample_rate || !stream.channels) throw new Error('The file has no audio stream.');

  const seconds = Number(info.format?.duration);

  // Tag names differ in case between formats (ID3 "title", Vorbis comments "TITLE"); Ogg keeps them on the stream.
  const tag = (name: string) => {
    for (const tags of [info.format?.tags, stream.tags]) {
      const value = Object.entries(tags ?? {}).find(([key]) => key.toLowerCase() === name)?.[1]?.trim();

      if (value) return value;
    }

    return undefined;
  };

  return {
    sampleRate: Number(stream.sample_rate),
    channels: stream.channels,
    durationMs: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null,
    tags: { title: tag('title'), artist: tag('artist') },
  };
}

/**
 * Decodes `input` to interleaved stereo Float32 at AUDIO_SAMPLE_RATE into `pcmOut`, computing
 * waveform peaks on the way. Returns the frame count and peaks.
 */
export async function decodeToPcm(input: string, pcmOut: string): Promise<{ frames: number; peaks: Int16Array }> {
  const acc = new PeakAccumulator();

  await decodeFloat32(input, pcmOut, AUDIO_CHANNELS, AUDIO_SAMPLE_RATE, (chunk) => acc.push(chunk));

  if (acc.frames === 0) throw new Error('The file contains no audio.');

  return { frames: acc.frames, peaks: acc.finish() };
}

/** Decodes `input` to mono Float32 samples at `sampleRate`, in memory (for a thumbnail waveform). */
export async function decodeMonoSamples(input: string, sampleRate: number): Promise<Float32Array> {
  const chunks: Buffer[] = [];

  await decodeFloat32(input, null, 1, sampleRate, (chunk) => chunks.push(chunk));
  const bytes = Buffer.concat(chunks);

  // A copy into a fresh buffer: the concatenation may start at an offset Float32Array can't use.
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength - (bytes.byteLength % 4)));
}

/** Decodes `input` to mono Float32 at `sampleRate` into `pcmOut` (for alignment); returns the sample count. */
export async function decodeToMono(input: string, pcmOut: string, sampleRate: number): Promise<number> {
  let bytes = 0;

  await decodeFloat32(input, pcmOut, 1, sampleRate, (chunk) => (bytes += chunk.byteLength));

  if (bytes === 0) throw new Error('The file contains no audio.');

  return bytes / 4;
}

/** Runs ffmpeg to decode `input` to Float32, handing each chunk to `onChunk` and, given `pcmOut`, writing it there. */
async function decodeFloat32(
  input: string,
  pcmOut: string | null,
  channels: number,
  sampleRate: number,
  onChunk: (chunk: Buffer) => void,
): Promise<void> {
  const child = spawn(
    ffmpegPath('ffmpeg'),
    ['-nostdin', '-hide_banner', '-loglevel', 'error', '-i', input, '-vn', '-ac', String(channels),
      '-ar', String(sampleRate), '-f', 'f32le', 'pipe:1'],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  let stderr = '';

  child.stderr.setEncoding('utf8').on('data', (s: string) => (stderr = (stderr + s).slice(-4000)));
  const exited = once(child, 'close') as Promise<[number | null, NodeJS.Signals | null]>;

  const out = pcmOut === null ? null : createWriteStream(pcmOut);

  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      onChunk(chunk);

      if (out && !out.write(chunk)) await once(out, 'drain');
    }
  } finally {
    if (out) {
      out.end();
      await once(out, 'close');
    }
  }

  const [code] = await exited;

  if (code !== 0) throw new Error(`ffmpeg could not decode the file: ${stderr.trim() || `exit code ${code}`}`);
}
