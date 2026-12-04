// Audio decoding via the system ffmpeg, and WAV writing for listening and parity checks.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export interface PcmAudio {
  sampleRate: number;
  channels: Float32Array[];
}

export async function decode(path: string, sampleRate: number, channelCount: 1 | 2): Promise<PcmAudio> {
  const args = ['-v', 'error', '-i', path, '-f', 'f32le', '-acodec', 'pcm_f32le',
    '-ac', String(channelCount), '-ar', String(sampleRate), 'pipe:1'];
  const ff = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const chunks: Buffer[] = [];
  let stderr = '';
  ff.stdout.on('data', (c: Buffer) => chunks.push(c));
  ff.stderr.on('data', (c: Buffer) => { stderr += c.toString(); });
  const code: number = await new Promise((resolve, reject) => {
    ff.on('error', reject);
    ff.on('close', resolve);
  });
  if (code !== 0) throw new Error(`ffmpeg exited with ${code}: ${stderr}`);

  const bytes = Buffer.concat(chunks);
  // Copy into a fresh buffer so the Float32Array view is 4-byte aligned.
  const interleaved = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  const frames = interleaved.length / channelCount;
  const channels = Array.from({ length: channelCount }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channelCount; c++) channels[c]![i] = interleaved[i * channelCount + c]!;
  }
  return { sampleRate, channels };
}

/** Writes 32-bit float WAV (WAVE_FORMAT_IEEE_FLOAT). */
export async function writeWav(path: string, audio: PcmAudio): Promise<void> {
  const n = audio.channels.length;
  const frames = audio.channels[0]!.length;
  const dataBytes = frames * n * 4;
  const buf = Buffer.alloc(58 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(50 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(18, 16);
  buf.writeUInt16LE(3, 20); // IEEE float
  buf.writeUInt16LE(n, 22);
  buf.writeUInt32LE(audio.sampleRate, 24);
  buf.writeUInt32LE(audio.sampleRate * n * 4, 28);
  buf.writeUInt16LE(n * 4, 32);
  buf.writeUInt16LE(32, 34);
  buf.writeUInt16LE(0, 36);
  buf.write('fact', 38);
  buf.writeUInt32LE(4, 42);
  buf.writeUInt32LE(frames, 46);
  buf.write('data', 50);
  buf.writeUInt32LE(dataBytes, 54);
  let o = 58;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < n; c++) { buf.writeFloatLE(audio.channels[c]![i]!, o); o += 4; }
  }
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, buf);
}

export function songAudioPath(song: string): string {
  return new URL(`../assets/songs/${song}/audio.mp3`, import.meta.url).pathname;
}
