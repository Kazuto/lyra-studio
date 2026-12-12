import { describe, expect, test } from 'vitest';
import { isUntitledFolder, projectFolderBase } from './project-name';

describe('projectFolderBase', () => {
  test('artist and title, or whichever there is', () => {
    expect(projectFolderBase({ artist: 'Mira Vale', title: 'Lanterns on the Water' })).toBe('Mira Vale - Lanterns on the Water');
    expect(projectFolderBase({ artist: '', title: 'Zombie' })).toBe('Zombie');
    expect(projectFolderBase({ artist: 'WIZO', title: '  ' })).toBe('WIZO');
    expect(projectFolderBase({ artist: '', title: '' })).toBe('Untitled');
  });

  test('characters no platform allows in a folder name become spaces', () => {
    expect(projectFolderBase({ artist: 'AC/DC', title: 'Who Made Who?' })).toBe('AC DC - Who Made Who');
    expect(projectFolderBase({ artist: '', title: 'a:b*c<d>e|f"g\\h\ti' })).toBe('a b c d e f g h i');
  });

  test('no trailing dots or spaces, no device names, a bounded length', () => {
    expect(projectFolderBase({ artist: '', title: 'Wait...' })).toBe('Wait');
    expect(projectFolderBase({ artist: '', title: '...' })).toBe('Untitled');
    expect(projectFolderBase({ artist: '', title: 'CON' })).toBe('CON_');
    expect(projectFolderBase({ artist: 'x'.repeat(100), title: 'y'.repeat(100) })).toHaveLength(120);
  });
});

test('isUntitledFolder', () => {
  expect(isUntitledFolder('Untitled.lyra')).toBe(true);
  expect(isUntitledFolder('Untitled 3.lyra')).toBe(true);
  expect(isUntitledFolder('Untitled Song.lyra')).toBe(false);
  expect(isUntitledFolder('My Song.lyra')).toBe(false);
});
