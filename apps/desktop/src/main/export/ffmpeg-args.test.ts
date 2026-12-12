import { describe, expect, test } from 'vitest';
import { exportEncoding } from '../../shared/export-job';
import { buildExportArgs, frameCount, type ExportArgsInput } from './ffmpeg-args';

describe('buildExportArgs', () => {
  const input: ExportArgsInput = {
    width: 1920,
    height: 1080,
    fps: 30,
    frames: 300,
    background: { kind: 'color', color: '#101018' },
    audioPath: '/p/media/song.mp3',
    outPath: '/out/song.mp4.partial',
    encoding: exportEncoding({ resolution: '1080p', fps: 30, quality: 'standard', codec: 'h264' }),
  };
  const args = buildExportArgs(input);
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

  test('H.264 at a quality capped at a bitrate, AAC, faststart, explicit mp4 (the .partial name has no usable extension)', () => {
    expect(after('-c:v')).toBe('libx264');
    expect(after('-crf')).toBe('18');
    expect(after('-maxrate')).toBe('8000k');
    expect(after('-bufsize')).toBe('16000k');
    expect(after('-b:a')).toBe('192k');
    expect(after('-movflags')).toBe('+faststart');
    expect(args.slice(-3)).toEqual(['-f', 'mp4', '/out/song.mp4.partial']);
    expect(after('-t')).toBe('10.000000');
  });

  test('H.265 with x265, at its preset and crf, logging errors only, tagged hvc1 for Apple players', () => {
    const h265 = buildExportArgs({
      ...input,
      encoding: exportEncoding({ resolution: '1080p', fps: 30, quality: 'standard', codec: 'h265' }),
    });
    const of = (flag: string) => h265[h265.indexOf(flag) + 1];

    expect([of('-c:v'), of('-preset'), of('-crf'), of('-maxrate'), of('-bufsize')]).toEqual([
      'libx265', 'medium', '17', '5600k', '11200k',
    ]);
    expect([of('-x265-params'), of('-tag:v')]).toEqual(['log-level=error', 'hvc1']);
    expect(args).not.toContain('-x265-params');
    expect(args).not.toContain('-tag:v');
    expect(h265.slice(-3)).toEqual(['-f', 'mp4', '/out/song.mp4.partial']);
  });

  test('AV1 with SVT-AV1, at its preset and crf, held to the cap, tuned for the eye and dark areas', () => {
    const av1 = buildExportArgs({
      ...input,
      encoding: exportEncoding({ resolution: '1080p', fps: 30, quality: 'standard', codec: 'av1' }),
    });
    const of = (flag: string) => av1[av1.indexOf(flag) + 1];

    expect([of('-c:v'), of('-preset'), of('-crf'), of('-maxrate'), of('-bufsize')]).toEqual([
      'libsvtav1', '8', '28', '6400k', '12800k',
    ]);
    expect(of('-svtav1-params')).toBe('mbr-overshoot-pct=0:tune=0:enable-variance-boost=1:luminance-qp-bias=50');
    expect(args).not.toContain('-svtav1-params');
    expect(av1.slice(-3)).toEqual(['-f', 'mp4', '/out/song.mp4.partial']);
  });

  test('a picture fills the frame, dimmed in RGB before the overlay', () => {
    const image = buildExportArgs({
      ...input,
      background: { kind: 'image', path: '/p/media/sky.png', dim: 0.4 },
    });
    const filter = image[image.indexOf('-filter_complex') + 1]!;

    expect(image.slice(image.indexOf('-loop'), image.indexOf('/p/media/sky.png') + 1)).toEqual([
      '-loop', '1', '-framerate', '30', '-i', '/p/media/sky.png',
    ]);
    expect(filter).toMatch(
      /^\[0:v\]setpts=PTS-STARTPTS,fps=30,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,format=gbrp,colorchannelmixer=rr=0\.6000:gg=0\.6000:bb=0\.6000\[bg\];\[bg\]\[1:v\]overlay=format=gbrp:/,
    );
  });

  test('a video loops, and is not dimmed at 0', () => {
    const video = buildExportArgs({ ...input, background: { kind: 'video', path: '/p/media/clip.mov', dim: 0 } });

    expect(video.slice(video.indexOf('-stream_loop'), video.indexOf('/p/media/clip.mov') + 1)).toEqual([
      '-stream_loop', '-1', '-i', '/p/media/clip.mov',
    ]);
    expect(video[video.indexOf('-filter_complex') + 1]).not.toContain('colorchannelmixer');
    expect(video.slice(video.indexOf('-map'), video.indexOf('-map') + 4)).toEqual(['-map', '[v]', '-map', '2:a:0']);
  });

  test('frame count rounds up', () => {
    expect(frameCount(10_000, 30)).toBe(300);
    expect(frameCount(10_001, 30)).toBe(301);
    expect(frameCount(1000, 25)).toBe(25);
  });
});
