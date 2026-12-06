import { describe, expect, it } from 'vitest';
import { formatBytes, formatDuration, formatEdited, formatTenths } from './format';

describe('formatDuration', () => {
  it('formats minutes and seconds, optionally with milliseconds', () => {
    expect(formatDuration(192_480)).toBe('3:12');
    expect(formatDuration(45_300, true)).toBe('0:45.300');
  });
});

describe('formatBytes', () => {
  it('uses KB, MB or GB, rounded', () => {
    expect(formatBytes(1200)).toBe('1 KB');
    expect(formatBytes(48_400_000)).toBe('48 MB');
    expect(formatBytes(248_217_600)).toBe('248 MB');
    expect(formatBytes(1_234_000_000)).toBe('1.2 GB');
  });
});

describe('formatTenths', () => {
  it('truncates to tenths', () => {
    expect(formatTenths(36_099)).toBe('0:36.0');
    expect(formatTenths(62_480)).toBe('1:02.4');
  });
});

describe('formatEdited', () => {
  const now = new Date(2026, 11, 4, 15, 0).getTime();
  const at = (...date: [number, number, number, number, number]) => formatEdited(new Date(...date).getTime(), now);

  it('says how long ago today', () => {
    expect(formatEdited(now - 30_000, now)).toBe('Just now');
    expect(at(2026, 11, 4, 14, 35)).toBe('25 min ago');
    expect(at(2026, 11, 4, 1, 0)).toBe('14 h ago');
  });

  it('names yesterday by the calendar, not by 24 hours', () => {
    expect(at(2026, 11, 3, 23, 30)).toBe('Yesterday');
    expect(at(2026, 11, 3, 1, 0)).toBe('Yesterday');
  });

  it('gives older dates, with the year only when it is not this one', () => {
    expect(at(2026, 10, 28, 12, 0)).toBe('Nov 28');
    expect(at(2025, 10, 28, 12, 0)).toBe('Nov 28, 2025');
  });
});
