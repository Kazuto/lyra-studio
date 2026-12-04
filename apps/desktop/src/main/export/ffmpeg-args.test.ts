import { describe, expect, test } from 'vitest';
import { buildExportArgs, frameCount } from './ffmpeg-args';

describe('buildExportArgs', () => {
  const args = buildExportArgs({
    width: 1920,
    height: 1080,
    fps: 30,
    frames: 300,
    backgroundColor: '#101018',
    audioPath: '/p/media/song.mp3',
    outPath: '/out/song.mp4.partial',
  });
  const after = (flag: string, from = 0) => args[args.indexOf(flag, from) + 1];

  test('inputs: color background, RGBA overlay on stdin, the song', () => {
    expect(args.filter((a) => a === '-i')).toHaveLength(3);
    expect(after('-i')).toBe('color=c=0x101018:s=1920x1080:r=30:d=10.000000');
    expect(args.slice(args.indexOf('rawvideo') - 1, args.indexOf('pipe:0') + 1)).toEqual([
      '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '1920x1080', '-r', '30', '-i', 'pipe:0',
    ]);
    expect(args).toContain('/p/media/song.mp3');
  });

  test('blends in RGB and converts once to BT.709 limited range, tagged as such', () => {
    expect(after('-filter_complex')).toBe(
      '[0:v][1:v]overlay=format=gbrp:eof_action=pass,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,' +
        'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv[v]',
    );
  });

  test('H.264 CRF 18, AAC 192k, faststart, explicit mp4 (the .partial name has no usable extension)', () => {
    expect(after('-c:v')).toBe('libx264');
    expect(after('-crf')).toBe('18');
    expect(after('-b:a')).toBe('192k');
    expect(after('-movflags')).toBe('+faststart');
    expect(args.slice(-3)).toEqual(['-f', 'mp4', '/out/song.mp4.partial']);
    expect(after('-t')).toBe('10.000000');
  });

  test('frame count rounds up', () => {
    expect(frameCount(10_000, 30)).toBe(300);
    expect(frameCount(10_001, 30)).toBe(301);
    expect(frameCount(1000, 25)).toBe(25);
  });
});
