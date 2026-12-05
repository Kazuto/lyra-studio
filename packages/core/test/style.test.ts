import { describe, expect, test } from 'vitest';
import {
  addSinger,
  applyPreset,
  BUILT_IN_PRESETS,
  createProject,
  defaultStyle,
  History,
  matchesPreset,
  parseProjectJson,
  removeSinger,
  renameSinger,
  serializeProject,
  setBackground,
  setLinesSinger,
  setPageBreak,
  setPageTime,
  setSingerColors,
  setStyle,
} from '../src';
import { makeProject } from './helpers';

/** The project as version 1 wrote it: a theme id, and a background without dim. */
function asVersion1(text: string): string {
  const { style: _, background, ...doc } = JSON.parse(text) as Record<string, unknown>;
  const { dim: __, ...bg } = background as Record<string, unknown>;

  return JSON.stringify({ ...doc, schemaVersion: 1, themeId: 'classic', background: bg });
}

describe('schema 2', () => {
  test('a version 1 project gets the Classic style and an undimmed background, and stays byte-stable', () => {
    const current = serializeProject(makeProject());
    const migrated = parseProjectJson(asVersion1(current));

    expect(migrated.style).toEqual(defaultStyle());
    expect(migrated.background).toEqual({ kind: 'color', color: '#101018', dim: 0 });
    expect(serializeProject(migrated)).toBe(current);
  });

  test('the built-in presets are valid, Classic is the default, and a style knows its preset', () => {
    expect(BUILT_IN_PRESETS.map((p) => p.id)).toEqual(['classic', 'lantern', 'neon', 'paper']);
    const style = createProject().style;

    expect(style.presetId).toBe('classic');
    const classic = BUILT_IN_PRESETS[0]!.preset;

    expect(matchesPreset(style, classic)).toBe(true);
    expect(matchesPreset({ ...style, wipe: 'line' }, classic)).toBe(false);
  });

  test('backing is left out of lead lines', () => {
    const text = serializeProject(makeProject());

    expect(text).not.toContain('"backing": false');
  });
});

describe('style commands', () => {
  test('setStyle merges groups; one undo step each', () => {
    const h = new History(makeProject());

    h.execute(setStyle({ wipe: 'word', font: { weight: 500 }, countdown: { enabled: true } }));
    expect(h.doc.style.wipe).toBe('word');
    expect(h.doc.style.font).toEqual({ ...defaultStyle().font, weight: 500 });
    expect(h.doc.style.countdown).toEqual({ enabled: true, afterGapMs: 4000 });
    h.undo();
    expect(h.doc.style).toEqual(defaultStyle());
  });

  test('a preset replaces the style and takes its background color, keeping a picture', () => {
    const h = new History(makeProject());
    const picture = {
      kind: 'image',
      color: '#000000',
      dim: 0,
      media: { path: 'media/bg.jpg', width: 1920, height: 1080 },
    } as const;

    h.execute(setBackground(picture));
    const lantern = BUILT_IN_PRESETS.find((p) => p.id === 'lantern')!;

    h.execute(applyPreset(lantern.id, lantern.preset));
    expect(h.doc.style.presetId).toBe('lantern');
    expect(matchesPreset(h.doc.style, lantern.preset)).toBe(true);
    expect(h.doc.background).toEqual({ ...picture, color: '#14121f', dim: 0.4 });
    expect(h.undoLabel()).toBe('Apply preset “Lantern”');
  });
});

describe('singers', () => {
  test('add, rename, color, assign, and remove hands the lines to another singer', () => {
    const h = new History(makeProject());
    const [first, second] = h.doc.lines;

    h.execute(addSinger({ id: 'theo', name: 'Theo' }));
    h.execute(renameSinger('theo', 'Theodor'));
    h.execute(setSingerColors('theo', { sungFill: '#ff8800' }));
    h.execute(setLinesSinger([second!.id], 'theo'));
    expect(h.doc.singers.at(-1)).toEqual({ id: 'theo', name: 'Theodor', colors: { sungFill: '#ff8800' } });
    expect(h.doc.lines[1]!.singerId).toBe('theo');
    h.execute(setLinesSinger([first!.id], 'nobody'));
    expect(h.doc.lines[0]!.singerId).toBe('singer-1');

    h.execute(removeSinger('singer-1'));
    expect(h.doc.singers.map((s) => s.id)).toEqual(['theo']);
    expect(h.doc.lines.every((l) => l.singerId === 'theo')).toBe(true);
    h.execute(removeSinger('theo'));
    expect(h.doc.singers).toHaveLength(1);
    h.execute(setSingerColors('theo', {}));
    expect(h.doc.singers[0]!.colors).toBeUndefined();
  });
});

describe('page overrides', () => {
  test('a line breaks, joins, or follows the rules; page times are set and reset', () => {
    const h = new History(makeProject());
    const id = h.doc.lines[1]!.id;

    h.execute(setPageBreak(id, 'break'));
    h.execute(setPageBreak(id, 'join'));
    expect(h.doc.paging.overrides.filter((o) => o.lineId === id)).toEqual([
      { kind: 'noBreakBefore', lineId: id },
    ]);
    h.execute(setPageBreak(id, 'auto'));
    expect(h.doc.paging.overrides.filter((o) => o.lineId === id)).toEqual([]);

    h.execute(setPageTime(id, 'showAt', 1234.6));
    h.execute(setPageTime(id, 'showAt', 2000));
    h.execute(setPageTime(id, 'clearAt', 9000));
    expect(h.doc.paging.overrides.filter((o) => o.lineId === id)).toEqual([
      { kind: 'showAt', lineId: id, at: 2000 },
      { kind: 'clearAt', lineId: id, at: 9000 },
    ]);
    h.execute(setPageTime(id, 'showAt', null));
    expect(h.doc.paging.overrides.filter((o) => o.lineId === id)).toEqual([
      { kind: 'clearAt', lineId: id, at: 9000 },
    ]);
  });
});
