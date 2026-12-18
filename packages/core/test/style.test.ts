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
  setSingerBox,
  setSingerColors,
  setStyle,
  setSyllablesSinger,
  singerOf,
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

  test('centered is the alignment left out, so a style set back to it matches its preset again', () => {
    const h = new History(makeProject());
    const classic = BUILT_IN_PRESETS[0]!.preset;

    h.execute(setStyle({ align: 'left' }));
    expect(h.doc.style.align).toBe('left');
    expect(matchesPreset(h.doc.style, classic)).toBe(false);
    h.execute(setStyle({ align: undefined }));
    expect(matchesPreset(h.doc.style, classic)).toBe(true);
    expect(serializeProject(h.doc)).not.toContain('"align"');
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

  test("a singer's box has its own font and alignment over the style's, merged and taken back", () => {
    const h = new History(makeProject());
    const singer = () => h.doc.singers[0]!;

    h.execute(setSingerBox('singer-1', { font: { family: 'Lyra Oswald', size: 0.08 }, align: 'left' }));
    h.execute(setSingerBox('singer-1', { font: { size: 0.1 } }));
    expect(singer()).toMatchObject({ font: { family: 'Lyra Oswald', size: 0.1 }, align: 'left' });
    expect(h.undoLabel()).toBe('Change singer box');

    h.execute(setSingerBox('singer-1', { font: { family: undefined }, align: undefined }));
    expect(singer().font).toEqual({ size: 0.1 });
    expect('align' in singer()).toBe(false);
    h.execute(setSingerBox('singer-1', { font: undefined }));
    expect('font' in singer()).toBe(false);
    h.execute(setSingerBox('nobody', { align: 'right' }));
    expect(h.doc.singers.map((s) => s.align)).toEqual([undefined]);
  });

  test("a singer's box is moved within the frame, and put back with the others", () => {
    const h = new History(makeProject());

    h.execute(setSingerBox('singer-1', { place: { x: 0.25, y: 1.2 } }));
    expect(h.doc.singers[0]!.place).toEqual({ x: 0.25, y: 1 });
    expect(h.undoLabel()).toBe('Move singer box');
    h.execute(setSingerBox('singer-1', { place: undefined }));
    expect('place' in h.doc.singers[0]!).toBe(false);
  });

  test('syllables go to another singer; a line all one singer sings becomes theirs', () => {
    const h = new History(makeProject());

    h.execute(addSinger({ id: 'theo', name: 'Theo' }));
    // "Hel/lo dar/ling": Theo sings "lo dar".
    const [hel, lo, dar, ling] = h.doc.lines[0]!.words.flatMap((w) => w.syllables);

    const singers = () => {
      const line = h.doc.lines[0]!;

      return [line.singerId, ...line.words.flatMap((w) => w.syllables.map((s) => s.singerId ?? '-'))];
    };

    h.execute(setSyllablesSinger([lo!.id, dar!.id], 'theo'));
    expect(singers()).toEqual(['singer-1', '-', 'theo', 'theo', '-']);
    expect(singerOf(h.doc.lines[0]!.words[0]!.syllables[1]!, h.doc.lines[0]!)).toBe('theo');

    // Once Theo sings all of it, it is Theo's line, and giving a syllable back marks just that one.
    h.execute(setSyllablesSinger([hel!.id, ling!.id], 'theo'));
    expect(singers()).toEqual(['theo', '-', '-', '-', '-']);
    h.execute(setSyllablesSinger([hel!.id], 'singer-1'));
    expect(singers()).toEqual(['theo', 'singer-1', '-', '-', '-']);

    // Nothing to change, or an unknown singer: no undo step.
    expect(h.execute(setSyllablesSinger([lo!.id], 'theo'))).toBe(false);
    expect(h.execute(setSyllablesSinger([lo!.id], 'nobody'))).toBe(false);

    // Giving the whole line to a singer includes the syllables someone else sang in it.
    h.execute(setLinesSinger([h.doc.lines[0]!.id], 'theo'));
    expect(singers()).toEqual(['theo', '-', '-', '-', '-']);
    h.undo();
    h.execute(removeSinger('singer-1'));
    expect(singers()).toEqual(['theo', '-', '-', '-', '-']);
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
