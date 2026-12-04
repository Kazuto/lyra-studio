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
}

/** Sample rate, channel count and duration of the first audio stream; throws if there is none. */
export async function probeAudio(input: string): Promise<ProbeResult> {
  const { stdout } = await execFileAsync(ffmpegPath('ffprobe'), [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'stream=sample_rate,channels:format=duration',
    '-of', 'json',
    input,
  ]);
  const info = JSON.parse(stdout) as { streams?: { sample_rate?: string; channels?: number }[]; format?: { duration?: string } };
  const stream = info.streams?.[0];
  if (!stream?.sample_rate || !stream.channels) throw new Error('The file has no audio stream.');
  const seconds = Number(info.format?.duration);
  return {
    sampleRate: Number(stream.sample_rate),
    channels: stream.channels,
    durationMs: Number.isFinite(seconds) && seconds > 0 ? Math.round(seconds * 1000) : null,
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

/** Decodes `input` to mono Float32 at `sampleRate` into `pcmOut` (for alignment); returns the sample count. */
export async function decodeToMono(input: string, pcmOut: string, sampleRate: number): Promise<number> {
  let bytes = 0;
  await decodeFloat32(input, pcmOut, 1, sampleRate, (chunk) => (bytes += chunk.byteLength));
  if (bytes === 0) throw new Error('The file contains no audio.');
  return bytes / 4;
}

async function decodeFloat32(
  input: string,
  pcmOut: string,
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

  const out = createWriteStream(pcmOut);
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      onChunk(chunk);
      if (!out.write(chunk)) await once(out, 'drain');
    }
  } finally {
    out.end();
    await once(out, 'close');
  }
  const [code] = await exited;
  if (code !== 0) throw new Error(`ffmpeg could not decode the file: ${stderr.trim() || `exit code ${code}`}`);
}
