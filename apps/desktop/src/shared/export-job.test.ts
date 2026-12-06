import { describe, expect, test } from 'vitest';
import {
  EXPORT_CODECS,
  EXPORT_FPS,
  EXPORT_QUALITIES,
  EXPORT_RESOLUTIONS,
  exportEncoding,
  maxExportBytes,
  parseVideoSettings,
  type ExportResolution,
} from './export-job';

const RESOLUTIONS = Object.keys(EXPORT_RESOLUTIONS) as ExportResolution[];
const X264 = { encoder: 'libx264', preset: 'medium' } as const;

describe('exportEncoding', () => {
  test('Standard H.264 keeps CRF 18 and AAC 192k, capped at YouTube’s upload rates', () => {
    expect(
      RESOLUTIONS.map((resolution) =>
        exportEncoding({ resolution, fps: 30, quality: 'standard', codec: 'h264' }),
      ),
    ).toEqual([
      { ...X264, crf: 18, maxrateKbps: 5000, bufsizeKbps: 10_000, audioKbps: 192 },
      { ...X264, crf: 18, maxrateKbps: 8000, bufsizeKbps: 16_000, audioKbps: 192 },
      { ...X264, crf: 18, maxrateKbps: 16_000, bufsizeKbps: 32_000, audioKbps: 192 },
      { ...X264, crf: 18, maxrateKbps: 40_000, bufsizeKbps: 80_000, audioKbps: 192 },
    ]);
  });

  test('Small halves the cap, High doubles it', () => {
    expect(exportEncoding({ resolution: '1080p', fps: 30, quality: 'small', codec: 'h264' })).toEqual({
      ...X264,
      crf: 23,
      maxrateKbps: 4000,
      bufsizeKbps: 8000,
      audioKbps: 128,
    });
    expect(exportEncoding({ resolution: '1080p', fps: 30, quality: 'high', codec: 'h264' })).toEqual({
      ...X264,
      crf: 16,
      maxrateKbps: 16_000,
      bufsizeKbps: 32_000,
      audioKbps: 256,
    });
  });

  test('H.265 is x265 on its own crf scale, capped at 70 % of H.264', () => {
    expect(
      EXPORT_QUALITIES.map((quality) =>
        exportEncoding({ resolution: '1080p', fps: 30, quality, codec: 'h265' }),
      ),
    ).toEqual([
      { encoder: 'libx265', preset: 'medium', crf: 22, maxrateKbps: 2800, bufsizeKbps: 5600, audioKbps: 128 },
      {
        encoder: 'libx265',
        preset: 'medium',
        crf: 17,
        maxrateKbps: 5600,
        bufsizeKbps: 11_200,
        audioKbps: 192,
      },
      {
        encoder: 'libx265',
        preset: 'medium',
        crf: 15,
        maxrateKbps: 11_200,
        bufsizeKbps: 22_400,
        audioKbps: 256,
      },
    ]);
  });

  test('AV1 is SVT-AV1 on its own crf scale, capped at 80 % of H.264', () => {
    expect(
      EXPORT_QUALITIES.map((quality) =>
        exportEncoding({ resolution: '1080p', fps: 30, quality, codec: 'av1' }),
      ),
    ).toEqual([
      { encoder: 'libsvtav1', preset: '8', crf: 42, maxrateKbps: 3200, bufsizeKbps: 6400, audioKbps: 128 },
      { encoder: 'libsvtav1', preset: '8', crf: 28, maxrateKbps: 6400, bufsizeKbps: 12_800, audioKbps: 192 },
      {
        encoder: 'libsvtav1',
        preset: '8',
        crf: 22,
        maxrateKbps: 12_800,
        bufsizeKbps: 25_600,
        audioKbps: 256,
      },
    ]);
  });

  test('60 fps gets half as much again; 25 fps the same as 30', () => {
    const cap = (fps: (typeof EXPORT_FPS)[number]) =>
      exportEncoding({ resolution: '2160p', fps, quality: 'standard', codec: 'h264' }).maxrateKbps;

    expect([cap(25), cap(30), cap(60)]).toEqual([40_000, 40_000, 60_000]);
  });

  test('every combination has whole-number bitrates', () => {
    for (const resolution of RESOLUTIONS) {
      for (const fps of EXPORT_FPS) {
        for (const quality of EXPORT_QUALITIES) {
          for (const codec of EXPORT_CODECS) {
            const { maxrateKbps, bufsizeKbps } = exportEncoding({ resolution, fps, quality, codec });

            expect(Number.isInteger(maxrateKbps) && Number.isInteger(bufsizeKbps)).toBe(true);
          }
        }
      }
    }
  });
});

describe('maxExportBytes', () => {
  test('the capped video, its rate buffer and the audio, with 1 % for the container', () => {
    // 4 minutes at 1080p30 Standard: (8000 + 192) kbit/s × 240 s + 16000 kbit = 247.76 MB, plus 1 %.
    expect(
      maxExportBytes({ resolution: '1080p', fps: 30, quality: 'standard', codec: 'h264' }, 240_000),
    ).toBe(250_237_600);
    // AV1: (6400 + 192) kbit/s × 240 s + 12800 kbit.
    expect(maxExportBytes({ resolution: '1080p', fps: 30, quality: 'standard', codec: 'av1' }, 240_000)).toBe(
      201_353_600,
    );
  });

  test('grows with the length', () => {
    const settings = { resolution: '720p', fps: 25, quality: 'small', codec: 'h264' } as const;

    expect(maxExportBytes(settings, 0)).toBe(631_250);
    expect(maxExportBytes(settings, 120_000)).toBeLessThan(maxExportBytes(settings, 121_000));
  });
});

describe('parseVideoSettings', () => {
  test('settings from before the codec choice are H.264; unknown codecs are refused', () => {
    const old = { resolution: '1080p', fps: 30, quality: 'standard' };

    expect(parseVideoSettings(old)).toEqual({ ...old, codec: 'h264' });
    expect(parseVideoSettings({ ...old, codec: 'av1' })).toEqual({ ...old, codec: 'av1' });
    expect(parseVideoSettings({ ...old, codec: 'hevc' })).toBeNull();
  });
});
