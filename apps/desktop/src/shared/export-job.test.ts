import { describe, expect, test } from 'vitest';
import {
  EXPORT_FPS,
  EXPORT_QUALITIES,
  EXPORT_RESOLUTIONS,
  exportEncoding,
  maxExportBytes,
  type ExportResolution,
} from './export-job';

const RESOLUTIONS = Object.keys(EXPORT_RESOLUTIONS) as ExportResolution[];

describe('exportEncoding', () => {
  test('Standard keeps CRF 18 and AAC 192k, capped at YouTube’s upload rates', () => {
    expect(
      RESOLUTIONS.map((resolution) => exportEncoding({ resolution, fps: 30, quality: 'standard' })),
    ).toEqual([
      { crf: 18, maxrateKbps: 5000, bufsizeKbps: 10_000, audioKbps: 192 },
      { crf: 18, maxrateKbps: 8000, bufsizeKbps: 16_000, audioKbps: 192 },
      { crf: 18, maxrateKbps: 16_000, bufsizeKbps: 32_000, audioKbps: 192 },
      { crf: 18, maxrateKbps: 40_000, bufsizeKbps: 80_000, audioKbps: 192 },
    ]);
  });

  test('Small halves the cap, High doubles it', () => {
    expect(exportEncoding({ resolution: '1080p', fps: 30, quality: 'small' })).toEqual({
      crf: 23,
      maxrateKbps: 4000,
      bufsizeKbps: 8000,
      audioKbps: 128,
    });
    expect(exportEncoding({ resolution: '1080p', fps: 30, quality: 'high' })).toEqual({
      crf: 16,
      maxrateKbps: 16_000,
      bufsizeKbps: 32_000,
      audioKbps: 256,
    });
  });

  test('60 fps gets half as much again; 25 fps the same as 30', () => {
    const cap = (fps: (typeof EXPORT_FPS)[number]) =>
      exportEncoding({ resolution: '2160p', fps, quality: 'standard' }).maxrateKbps;

    expect([cap(25), cap(30), cap(60)]).toEqual([40_000, 40_000, 60_000]);
  });

  test('every combination has whole-number bitrates', () => {
    for (const resolution of RESOLUTIONS) {
      for (const fps of EXPORT_FPS) {
        for (const quality of EXPORT_QUALITIES) {
          const { maxrateKbps, bufsizeKbps } = exportEncoding({ resolution, fps, quality });

          expect(Number.isInteger(maxrateKbps) && Number.isInteger(bufsizeKbps)).toBe(true);
        }
      }
    }
  });
});

describe('maxExportBytes', () => {
  test('the capped video, its rate buffer and the audio, with 1 % for the container', () => {
    // 4 minutes at 1080p30 Standard: (8000 + 192) kbit/s × 240 s + 16000 kbit = 247.76 MB, plus 1 %.
    expect(maxExportBytes({ resolution: '1080p', fps: 30, quality: 'standard' }, 240_000)).toBe(250_237_600);
  });

  test('grows with the length', () => {
    const settings = { resolution: '720p', fps: 25, quality: 'small' } as const;

    expect(maxExportBytes(settings, 0)).toBe(631_250);
    expect(maxExportBytes(settings, 120_000)).toBeLessThan(maxExportBytes(settings, 121_000));
  });
});
