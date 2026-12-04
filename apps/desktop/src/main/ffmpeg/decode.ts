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
}

/** Sample rate and channel count of the first audio stream; throws if there is none. */
export async function probeAudio(input: string): Promise<ProbeResult> {
  const { stdout } = await execFileAsync(ffmpegPath('ffprobe'), [
    '-v', 'error',
    '-select_streams', 'a:0',
    '-show_entries', 'stream=sample_rate,channels',
    '-of', 'json',
    input,
  ]);
  const stream = (JSON.parse(stdout) as { streams?: { sample_rate?: string; channels?: number }[] }).streams?.[0];
  if (!stream?.sample_rate || !stream.channels) throw new Error('The file has no audio stream.');
  return { sampleRate: Number(stream.sample_rate), channels: stream.channels };
}

/**
 * Decodes `input` to interleaved stereo Float32 at AUDIO_SAMPLE_RATE into `pcmOut`, computing
 * waveform peaks on the way. Returns the frame count and peaks.
 */
export async function decodeToPcm(input: string, pcmOut: string): Promise<{ frames: number; peaks: Int16Array }> {
  const child = spawn(
    ffmpegPath('ffmpeg'),
    ['-nostdin', '-hide_banner', '-loglevel', 'error', '-i', input, '-vn', '-ac', String(AUDIO_CHANNELS),
      '-ar', String(AUDIO_SAMPLE_RATE), '-f', 'f32le', 'pipe:1'],
    { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true },
  );
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (s: string) => (stderr = (stderr + s).slice(-4000)));
  const exited = once(child, 'close') as Promise<[number | null, NodeJS.Signals | null]>;

  const out = createWriteStream(pcmOut);
  const acc = new PeakAccumulator();
  try {
    for await (const chunk of child.stdout as AsyncIterable<Buffer>) {
      acc.push(chunk);
      if (!out.write(chunk)) await once(out, 'drain');
    }
  } finally {
    out.end();
    await once(out, 'close');
  }
  const [code] = await exited;
  if (code !== 0) throw new Error(`ffmpeg could not decode the file: ${stderr.trim() || `exit code ${code}`}`);
  if (acc.frames === 0) throw new Error('The file contains no audio.');
  return { frames: acc.frames, peaks: acc.finish() };
}
