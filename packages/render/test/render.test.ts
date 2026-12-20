import { describe, expect, test } from 'vitest';
import { produce, type Draft } from 'immer';
import {
  counterIdGen,
  createProject,
  defaultStyle,
  hueOf,
  parseLyrics,
  syllableSequence,
  turnColors,
  type LineAlign,
  type Project,
} from '@lyra/core';
import {
  BUNDLED_FONTS,
  cssFamily,
  frameKey,
  frameState,
  boxConflicts,
  layoutOverlay,
  lineRects,
  movedPlace,
  NAME_BASELINE_EM,
  namedLineSpacing,
  overlayFonts,
  wipeX,
  type TextMeasurer,
} from '../src';

/** Every character is half the font size wide. */
const fake: TextMeasurer = {
  measure: (text, font) => text.length * 0.5 * Number(/([\d.]+)px/.exec(font)![1]),
};
const SIZE = { width: 1920, height: 1080 };
const STYLE = defaultStyle();
const BASE_PX = STYLE.font.size * 1080;

/**
 * A page-swap project from lyrics. Syllables are 400 ms each, back to back from `start`, except a
 * 1 s gap after the first syllable.
 */
function project(text: string, edit: (d: Draft<Project>) => void = () => {}, start = 3000): Project {
  const { lines, overrides, singers } = parseLyrics(text, { language: 'en', idGen: counterIdGen() });
  const p = createProject({ title: 'T' });

  return produce(
    { ...p, lines, singers, paging: { ...p.paging, mode: 'pageSwap' as const, overrides } },
    (d) => {
      let t = start;

      syllableSequence(d.lines).forEach((r, i) => {
        if (i === 1) t += 1000;

        r.syllable.start = t;
        r.syllable.end = t + 400;
        t += 400;
      });
      edit(d);
    },
  );
}

const layoutOf = (p: Project) => layoutOverlay(p, SIZE, fake);

describe('layout', () => {
  const p = project('hel/lo world\nsec/ond line');
  const [l1, l2] = layoutOf(p).lines;

  test('centered lines in fixed slots above the bottom margin', () => {
    expect(l1!.width).toBeCloseTo(11 * 0.5 * BASE_PX);
    expect(l1!.x).toBeCloseTo((1920 - l1!.width) / 2);
    expect(l2!.baseline).toBeCloseTo(1080 * (1 - STYLE.margin));
    expect(l2!.baseline - l1!.baseline).toBeCloseTo(STYLE.lineSpacing * BASE_PX);
  });

  test('syllables come from prefix widths and skip the space between words', () => {
    const unit = 0.5 * l1!.fontPx;

    expect(l1!.segments.map((s) => [s.x0 / unit, s.x1 / unit])).toEqual([
      [0, 3],
      [3, 5],
      [6, 11],
    ]);
  });

  test('a line wider than the frame shrinks to fit', () => {
    const wide = layoutOf(project('x'.repeat(80))).lines[0]!;

    expect(wide.width).toBeCloseTo(1920 * (1 - 2 * STYLE.sideMargin));
    expect(wide.fontPx).toBeLessThan(BASE_PX);
  });

  test("a singer's colors go over the style's, turned to the hue of their own sung color", () => {
    const colors = layoutOf(
      produce(p, (d) => {
        d.singers[0]!.colors = { sungFill: '#ff0000' };
      }),
    ).lines[0]!.colors;

    expect(colors).toEqual({
      ...turnColors(STYLE.colors, hueOf('#ff0000')! - hueOf(STYLE.colors.sungFill)!),
      sungFill: '#ff0000',
    });
    // White stays white.
    expect(colors.sungOutline).toBe(STYLE.colors.sungOutline);
  });

  test.each([
    ['top', 1080 * STYLE.margin + BASE_PX],
    ['center', 540 - 0.5 * STYLE.lineSpacing * BASE_PX + 0.35 * BASE_PX],
  ] as const)('the lead block can sit at the %s', (position, first) => {
    const [a, b] = layoutOf(
      produce(p, (d) => {
        d.style.position = position;
      }),
    ).lines;

    expect(a!.baseline).toBeCloseTo(first);
    expect(b!.baseline - a!.baseline).toBeCloseTo(STYLE.lineSpacing * BASE_PX);
  });
});

describe('backing vocals', () => {
  const p = project('hel/lo world\n(ooh ooh)');
  const backing = (q: Project) => layoutOf(q).lines.find((l) => l.track === 'backing')!;
  const px = BASE_PX * STYLE.backing.scale;

  test("at the top of the frame, smaller, italic, in the backing colors over the singer's", () => {
    const b = backing(p);

    expect(b.baseline).toBeCloseTo(1080 * STYLE.margin + px);
    expect(b.font).toMatch(new RegExp(`^italic 700 ${px.toFixed(2)}px`));
    expect(b.colors).toEqual({ ...STYLE.colors, ...STYLE.backing.colors });
    expect(b.glow).toBe(false);
    expect(b.label).toBeNull();
    expect(b.countdown).toBeNull();
  });

  test('right above the lead block, or below it when the lead block is at the top', () => {
    const lead = layoutOf(p).lines.find((l) => l.track === 'lead')!;
    const between = (STYLE.lineSpacing * BASE_PX + STYLE.lineSpacing * px) / 2;
    const above = backing(
      produce(p, (d) => {
        d.style.backing.position = 'aboveLead';
      }),
    );
    const below = backing(
      produce(p, (d) => {
        d.style.position = 'top';
      }),
    );

    // The lead line is in slot 0 of 2.
    expect(above.baseline).toBeCloseTo(lead.baseline - between);
    expect(below.baseline).toBeCloseTo(1080 * STYLE.margin + BASE_PX + STYLE.lineSpacing * BASE_PX + between);
  });
});

describe('wipe', () => {
  const p = project('hel/lo world');
  const line = layoutOf(p).lines[0]!;
  const [hel, lo, world] = line.segments as [
    (typeof line.segments)[0],
    (typeof line.segments)[0],
    (typeof line.segments)[0],
  ];

  test('by syllable: nothing before, linear within, holds in gaps, full after', () => {
    expect(wipeX(line, 2999)).toBe(0);
    expect(wipeX(line, 3200)).toBeCloseTo((hel.x0 + hel.x1) / 2);
    expect(wipeX(line, 3900)).toBe(hel.x1); // 1 s gap after "hel"
    expect(wipeX(line, 4400 + 200)).toBeCloseTo((lo.x0 + lo.x1) / 2);
    expect(wipeX(line, 99_999)).toBe(world.x1);
  });

  test('the sung colors reach past a finished word into the space, and over the whole sung line', () => {
    // "world" starts after a pause.
    const late = produce(p, (d) => {
      Object.assign(d.lines[0]!.words[1]!.syllables[0]!, { start: 5500, end: 5900 });
    });
    const reach = (t: number) => frameState(layoutOf(late), t).lines[0]!.reach;

    expect(reach(3200)).toBeCloseTo((hel.x0 + hel.x1) / 2); // wiping: the wipe
    expect(reach(3900)).toBe(hel.x1); // "hel" sung, "lo" next in the same word
    expect(reach(5000)).toBeCloseTo((lo.x1 + world.x0) / 2); // "hello" sung
    expect(reach(6000)).toBe(Infinity);
  });

  test('by word and by line: one sweep from the first start to the last end', () => {
    const by = (wipe: 'word' | 'line') =>
      layoutOf(
        produce(p, (d) => {
          d.style.wipe = wipe;
        }),
      ).lines[0]!.segments;

    expect(by('word')).toEqual([
      { x0: hel.x0, x1: lo.x1, start: 3000, end: 4800 },
      { x0: world.x0, x1: world.x1, start: 4800, end: 5200 },
    ]);
    expect(by('line')).toEqual([{ x0: hel.x0, x1: world.x1, start: 3000, end: 5200 }]);
  });

  test('a soft edge is widest mid-segment and narrows to nothing at its ends', () => {
    const soft = layoutOf(
      produce(p, (d) => {
        d.style.softEdge = true;
      }),
    );
    const edge = (t: number) => frameState(soft, t).lines[0]!.edge;

    expect(edge(3200)).toBeCloseTo(0.25 * BASE_PX);
    expect(edge(3010)).toBeCloseTo(2 * wipeX(line, 3010));
    expect(edge(3900)).toBe(0); // holding in the gap
    expect(frameState(layoutOf(p), 3200).lines[0]!.edge).toBe(0);
  });
});

describe('frames', () => {
  test('keys are null while a wipe moves or a line fades, and stable during a hold', () => {
    const layout = layoutOf(project('hel/lo world'));
    const { showAt, clearAt } = layout.lines[0]!;

    expect(frameKey(layout, showAt - 1)).toBe('empty');
    expect(frameKey(layout, showAt + 10)).toBeNull(); // fading in
    expect(frameKey(layout, 3200)).toBeNull(); // wiping
    expect(frameKey(layout, 3500)).not.toBeNull();
    expect(frameKey(layout, 3500)).toBe(frameKey(layout, 4300)); // same hold in the gap
    expect(frameKey(layout, 3500)).not.toBe(frameKey(layout, 5000));
    expect(frameState(layout, clearAt - 10).lines[0]!.alpha).toBeLessThan(1); // fading out
  });

  test('rolling: each line fades on its own', () => {
    const layout = layoutOf(
      project('hel/lo world\nsec/ond line\nthird one', (d) => {
        d.paging.mode = 'rolling';
      }),
    );
    // "third one" takes the first line's slot as that line ends (5200).
    const state = frameState(layout, 5200 + STYLE.fadeMs / 2);

    expect(state.lines.map((v) => [v.line.text, v.alpha])).toEqual([
      ['second line', 1],
      ['third one', 0.5],
    ]);
    expect(state.lines[1]!.line.baseline).toBeCloseTo(layout.lines[0]!.baseline);
  });
});

describe('singer names', () => {
  const text = '[Mira]\none two\nthree four\n[Theo]\nfive six';
  const labels = (edit: (d: Draft<Project>) => void) =>
    layoutOf(project(text, edit)).lines.map((l) => l.label?.text ?? null);

  const SPACING = STYLE.lineSpacing * BASE_PX;
  const NAMED = namedLineSpacing(STYLE.lineSpacing) * BASE_PX;

  test('centered above the first line of a page and where the singer changes', () => {
    expect(labels((d) => (d.style.singerNames = true))).toEqual(['MIRA', null, 'THEO']);

    const [first] = layoutOf(project(text, (d) => (d.style.singerNames = true))).lines;
    const label = first!.label!;

    expect(label.x + label.width / 2).toBeCloseTo(first!.x + first!.width / 2);
    expect(label.baseline).toBeCloseTo(first!.baseline - NAME_BASELINE_EM * BASE_PX);
  });

  test('a name keeps the usual gap between lines to the line above, or at least a quarter em', () => {
    expect(namedLineSpacing(2) - 2).toBeCloseTo(namedLineSpacing(1.45) - 1.45);
    expect(namedLineSpacing(1)).toBeCloseTo(namedLineSpacing(1.2));
    expect(namedLineSpacing(1)).toBeGreaterThan(1.5);
  });

  test('a line with a name goes further down from the line above; the others keep their place', () => {
    const [mira, three, theo] = layoutOf(
      project(text, (d) => {
        d.style.singerNames = true;
        d.paging.linesPerPage = 3;
      }),
    ).lines;

    expect(mira!.baseline).toBeCloseTo(1080 * (1 - STYLE.margin) - 2 * SPACING);
    expect(three!.baseline - mira!.baseline).toBeCloseTo(SPACING);
    expect(theo!.baseline - three!.baseline).toBeCloseTo(NAMED);
  });

  test('rolling: each line is placed on its own, and only a line with a name goes further down', () => {
    // Slots 0, 1, 0, 1: "b" shows with "a" and "c", Theo's "d" with "c".
    const lines = layoutOf(
      project('[Mira]\na\nb\nc\n[Theo]\nd', (d) => {
        d.style.singerNames = true;
        d.paging.mode = 'rolling';
      }),
    ).lines;
    const [a, b, c, d] = lines.map((l) => l.baseline);

    expect(lines.map((l) => l.label?.text ?? null)).toEqual(['MIRA', null, null, 'THEO']);
    expect(c).toBe(a);
    expect(b! - a!).toBeCloseTo(SPACING);
    expect(d! - c!).toBeCloseTo(NAMED);
  });

  test('only when switched on and more than one singer sings', () => {
    expect(labels(() => {})).toEqual([null, null, null]);

    const [one, two] = layoutOf(project('one\ntwo', (d) => (d.style.singerNames = true))).lines;

    expect([one!.label, two!.label]).toEqual([null, null]);
    expect(two!.baseline - one!.baseline).toBeCloseTo(SPACING);
  });
});

describe('singers apart', () => {
  // Mira and Theo take turns line by line, so each box holds its singer's two lines.
  const text = '[Mira]\none two\n[Theo]\nthree four\n[Mira]\nfive six\n[Theo]\nseven eight';
  const SPACING = STYLE.lineSpacing * BASE_PX;
  const lines = (t: string, edit: (d: Draft<Project>) => void = () => {}) =>
    Object.fromEntries(
      layoutOf(
        project(t, (d) => {
          d.paging.singers = 'apart';
          edit(d);
        }),
      ).lines.map((l) => [l.text, l]),
    );

  test("each singer's lines in a box of their own, stacked at the bottom with half a line between", () => {
    const l = lines(text);
    const bottom = 1080 * (1 - STYLE.margin);

    expect(l['seven eight']!.baseline).toBeCloseTo(bottom);
    expect(l['three four']!.baseline).toBeCloseTo(bottom - SPACING);
    expect(l['five six']!.baseline).toBeCloseTo(bottom - 2.5 * SPACING);
    expect(l['one two']!.baseline).toBeCloseTo(bottom - 3.5 * SPACING);
  });

  test.each([
    ['top', (first: number) => expect(first).toBeCloseTo(1080 * STYLE.margin + BASE_PX)],
    ['center', (first: number) => expect(first + 1.75 * SPACING).toBeCloseTo(540 + 0.35 * BASE_PX)],
  ] as const)('the stack can sit at the %s', (position, expectFirst) => {
    const l = lines(text, (d) => (d.style.position = position));

    expectFirst(l['one two']!.baseline);
    expect(l['seven eight']!.baseline - l['one two']!.baseline).toBeCloseTo(3.5 * SPACING);
  });

  test("a box's next page takes its place, whatever the other box shows", () => {
    // Mira's pages are "a b" and "c"; Theo's "d" is in his box all along.
    const l = lines('[Mira]\na\nb\nc\n[Theo]\nd');

    expect(l.c!.baseline).toBe(l.a!.baseline);
    expect(l.d!.baseline - l.a!.baseline).toBeCloseTo(2.5 * SPACING);
  });

  test("a name goes above each of a box's pages", () => {
    const labels = (singers: 'apart' | 'together') =>
      Object.values(
        lines(text, (d) => {
          d.style.singerNames = true;
          d.paging.singers = singers;
        }),
      )
        .sort((a, b) => a.showAt - b.showAt || a.baseline - b.baseline)
        .map((l) => [l.text, l.label?.text ?? null]);

    expect(labels('apart')).toEqual([
      ['one two', 'MIRA'],
      ['five six', null],
      ['three four', 'THEO'],
      ['seven eight', null],
    ]);
    // Together, every line changes the singer.
    expect(labels('together').map(([, label]) => label)).toEqual(['MIRA', 'THEO', 'MIRA', 'THEO']);
  });

  test('backing lines go right above the stack, or below it when it is at the top', () => {
    const px = BASE_PX * STYLE.backing.scale;
    const between = (SPACING + STYLE.lineSpacing * px) / 2;
    const above = lines(`${text}\n(ooh)`, (d) => (d.style.backing.position = 'aboveLead'));
    const below = lines(`${text}\n(ooh)`, (d) => (d.style.position = 'top'));

    expect(above.ooh!.baseline).toBeCloseTo(above['one two']!.baseline - between);
    expect(below.ooh!.baseline).toBeCloseTo(below['seven eight']!.baseline + between);
  });

  test("a singer's own text size, font and alignment for their box; the boxes keep half a line between", () => {
    const l = lines(text, (d) => {
      d.style.singerNames = true;
      d.singers[0]!.font = { size: 2 * STYLE.font.size, family: 'Lyra Oswald' };
      d.singers[0]!.align = 'left';
    });
    const mira = l['one two']!;
    const theo = l['three four']!;
    const bottom = 1080 * (1 - STYLE.margin);

    expect(mira.fontPx).toBeCloseTo(2 * BASE_PX);
    expect(mira.font).toContain('Oswald');
    expect(mira.label!.font).toContain('Oswald');
    expect(mira.x).toBeCloseTo(1920 * STYLE.sideMargin);
    expect(theo.fontPx).toBeCloseTo(BASE_PX);
    expect(theo.font).not.toContain('Oswald');
    expect(theo.x).toBeCloseTo((1920 - theo.width) / 2);
    // Mira's lines are twice as far apart, and the gap between the boxes is between the two.
    expect(l['seven eight']!.baseline).toBeCloseTo(bottom);
    expect(l['five six']!.baseline - mira.baseline).toBeCloseTo(2 * SPACING);
    expect(theo.baseline - l['five six']!.baseline).toBeCloseTo(1.5 * 1.5 * SPACING);
  });

  test("together, a singer's own look is left aside", () => {
    const own = (singers: 'apart' | 'together') =>
      project(text, (d) => {
        d.paging.singers = singers;
        d.singers[0]!.font = { size: 2 * STYLE.font.size, family: 'Lyra Oswald' };
        d.singers[0]!.align = 'left';
      });

    expect(layoutOf(own('together'))).toEqual(
      layoutOf(
        produce(own('together'), (d) => {
          d.singers = d.singers.map(({ font: _, align: __, ...s }) => s);
        }),
      ),
    );
    const oswald = (singers: 'apart' | 'together') =>
      overlayFonts(own(singers)).fonts.filter((f) => f.includes('Oswald'));

    expect(oswald('together')).toEqual([]);
    expect(oswald('apart')).toHaveLength(1);
  });

  test('with one singer, apart lays out the same as together', () => {
    const one = project('one\ntwo\nthree');
    const apart = layoutOf(
      produce(one, (d) => {
        d.paging.singers = 'apart';
      }),
    );

    expect(apart.lines).toEqual(layoutOf(one).lines);
    expect(apart.boxes.map((b) => b.singerId)).toEqual([one.singers[0]!.id]);
    expect(layoutOf(one).boxes).toEqual([]);
  });

  describe('a moved box', () => {
    const moved = (place: { x: number; y: number }, edit: (d: Draft<Project>) => void = () => {}) =>
      layoutOf(
        project(text, (d) => {
          d.paging.singers = 'apart';
          d.singers[0]!.place = place;
          edit(d);
        }),
      );
    const byText = (layout: ReturnType<typeof layoutOf>) =>
      Object.fromEntries(layout.lines.map((l) => [l.text, l]));

    test('in the upper half keeps its top, in the lower half its last baseline; the others stack without it', () => {
      const upper = byText(moved({ x: 0.5, y: 0.1 }));
      const lower = byText(moved({ x: 0.5, y: 0.7 }));
      const bottom = 1080 * (1 - STYLE.margin);

      expect(upper['one two']!.baseline).toBeCloseTo(108 + BASE_PX);
      expect(upper['five six']!.baseline).toBeCloseTo(108 + BASE_PX + SPACING);
      expect(lower['five six']!.baseline).toBeCloseTo(756);
      // Theo stacks alone at the bottom.
      expect(upper['seven eight']!.baseline).toBeCloseTo(bottom);
      expect(upper['three four']!.baseline).toBeCloseTo(bottom - SPACING);
    });

    test('its lines line up where it was put, within the side margins', () => {
      const left = byText(moved({ x: 0.3, y: 0.1 }, (d) => (d.singers[0]!.align = 'left')));
      const right = byText(moved({ x: 0.3, y: 0.1 }, (d) => (d.singers[0]!.align = 'right')));
      const center = byText(moved({ x: 0.3, y: 0.1 }));
      const edge = byText(moved({ x: 0.99, y: 0.1 }, (d) => (d.singers[0]!.align = 'left')));

      expect(left['one two']!.x).toBeCloseTo(576);
      expect(right['one two']!.x + right['one two']!.width).toBeCloseTo(576);
      expect(center['one two']!.x + center['one two']!.width / 2).toBeCloseTo(576);
      expect(edge['one two']!.x + edge['one two']!.width).toBeCloseTo(1920 * (1 - STYLE.sideMargin));
    });

    test('moving a box by some distance moves its lines by as much, across the middle too', () => {
      const before = layoutOf(project(text, (d) => (d.paging.singers = 'apart')));
      const mira = before.boxes[0]!;

      for (const [dx, dy] of [
        [-200, -400],
        [150, -40],
      ] as const) {
        const after = moved(movedPlace(mira, dx, dy, SIZE));

        expect(after.boxes[0]).toMatchObject({ placed: true, x: mira.x + dx, top: mira.top + dy });
        expect(after.lines[0]!.baseline).toBeCloseTo(before.lines[0]!.baseline + dy);
      }
    });

    test('boxes conflict where their lines overlap while both are on screen, merged per singer', () => {
      // Mira's box moved onto Theo's: her pages (one two / five six) show with his.
      const onTop = moved({ x: 0.5, y: 0.95 });
      const conflicts = boxConflicts(onTop);
      const [mira, theo] = onTop.boxes.map((b) => b.singerId);
      const both = onTop.lines.filter((l) => l.text === 'one two' || l.text === 'three four');

      expect(conflicts.get(mira!)).toEqual([
        {
          singerId: theo,
          from: Math.max(...both.map((l) => l.showAt)),
          // Until Mira's last page clears, before Theo's.
          to: Math.max(...onTop.lines.filter((l) => l.box === 0).map((l) => l.clearAt)),
        },
      ]);
      expect(conflicts.get(theo!)).toEqual([{ ...conflicts.get(mira!)![0], singerId: mira }]);
      expect(boxConflicts(moved({ x: 0.5, y: 0.1 })).size).toBe(0);
      expect(boxConflicts(layoutOf(project(text, (d) => (d.paging.singers = 'apart')))).size).toBe(0);
    });

    test("a box's bounds cover its lines, names and countdowns over the song", () => {
      const layout = moved({ x: 0.5, y: 0.1 }, (d) => {
        d.style.singerNames = true;
        d.style.countdown.enabled = true;
      });
      const mira = layout.boxes[0]!.bounds;
      const rects = layout.lines
        .filter((l) => l.text === 'one two' || l.text === 'five six')
        .flatMap(lineRects);

      expect(rects.length).toBeGreaterThan(2);

      for (const r of rects) {
        expect(r.x).toBeGreaterThanOrEqual(mira.x);
        expect(r.y).toBeGreaterThanOrEqual(mira.y);
        expect(r.x + r.width).toBeLessThanOrEqual(mira.x + mira.width + 1e-9);
        expect(r.y + r.height).toBeLessThanOrEqual(mira.y + mira.height + 1e-9);
      }
    });
  });
});

describe('a line two singers sing', () => {
  // Theo sings "lo dear" in Mira's line.
  const p = project('[Mira]\nhel/lo dear world\n[Theo]\nfive six', (d) => {
    d.style.singerNames = true;
    d.lines[0]!.words[0]!.syllables[1]!.singerId = d.singers[1]!.id;
    d.lines[0]!.words[1]!.syllables[0]!.singerId = d.singers[1]!.id;
  });

  test("each stretch in its singer's colors, changing within a word or mid-space; the name stays the line's", () => {
    const [mixed, theo] = layoutOf(p).lines;
    const ch = mixed!.fontPx / 2;

    // "hel" | "lo dear" | " world": the last change is in the middle of the space before "world".
    expect(mixed!.runs!.map((r) => r.x0 / ch)).toEqual([0, 3, 10.5]);
    expect(mixed!.runs!.map((r) => r.colors)).toEqual([mixed!.colors, theo!.colors, mixed!.colors]);
    expect(mixed!.label!.text).toBe('MIRA');
    expect(theo!.runs).toBeNull();
  });
});

describe('countdown', () => {
  const countdown = (on: boolean) =>
    layoutOf(
      project('one\ntwo\nthree', (d) => {
        d.style.countdown.enabled = on;
        // Lines show 5 s ahead, so the countdown is limited to its 3 s rather than by the line.
        d.paging.leadInMs = 5000;
        // "three" follows a 6 s pause.
        d.lines[2]!.words[0]!.syllables[0]!.start = 11_000;
        d.lines[2]!.words[0]!.syllables[0]!.end = 11_400;
      }),
    );

  test('before the first line and after long pauses, a dot going on each beat', () => {
    const layout = countdown(true);
    const [one, two, three] = layout.lines;

    expect(one!.countdown).toMatchObject({ from: one!.showAt, to: 3000 });
    expect(two!.countdown).toBeNull();
    expect(three!.countdown).toMatchObject({ from: 8000, to: 11_000 });

    const dots = (t: number) => frameState(layout, t).lines.find((v) => v.line === three)!.dots;

    expect([8000, 8999, 9000, 10_999, 11_000].map(dots)).toEqual([3, 3, 2, 1, 0]);
  });

  test('not when switched off', () => {
    expect(countdown(false).lines.every((l) => l.countdown === null)).toBe(true);
  });
});

describe('alignment', () => {
  const MARGIN = 1920 * STYLE.sideMargin;
  const first = (align: LineAlign | undefined, edit: (d: Draft<Project>) => void = () => {}) =>
    layoutOf(
      project('[Mira]\none two\n[Theo]\nthree', (d) => {
        d.style.align = align;
        edit(d);
      }),
    ).lines[0]!;

  test('on the left or the right margin, or centered when left out', () => {
    const left = first('left');
    const right = first('right');
    const center = first(undefined);

    expect(left.x).toBeCloseTo(MARGIN);
    expect(right.x + right.width).toBeCloseTo(1920 - MARGIN);
    expect(center.x).toBeCloseTo((1920 - center.width) / 2);
    expect(first('center')).toEqual(center);
  });

  test("a singer's name lines up with its line", () => {
    const named = (align: LineAlign) => first(align, (d) => (d.style.singerNames = true));
    const left = named('left');
    const right = named('right');

    expect(left.label!.x).toBeCloseTo(left.x);
    expect(right.label!.x + right.label!.width).toBeCloseTo(right.x + right.width);
  });

  test('left-aligned, the countdown goes first and the name right after it', () => {
    const line = first('left', (d) => {
      d.style.singerNames = true;
      d.style.countdown.enabled = true;
    });
    const dots = line.countdown!;

    expect(dots.x - dots.radius).toBeCloseTo(line.x);
    expect(line.label!.x).toBeCloseTo(dots.x + 2 * dots.step + dots.radius + 0.3 * BASE_PX);
  });
});

describe('title card', () => {
  const card = (start: number) =>
    layoutOf(
      project(
        'one two',
        (d) => {
          d.style.titleCard = true;
          d.meta.artist = 'Mira Vale';
        },
        start,
      ),
    );

  test('title and artist until the first line shows, fading out', () => {
    const layout = card(8000);
    const until = layout.lines[0]!.showAt;

    expect(layout.titleCard).toMatchObject({ until, texts: [{ text: 'T' }, { text: 'Mira Vale' }] });
    expect(frameKey(layout, 100)).toBe('title');
    expect(frameKey(layout, until - 10)).toBeNull();
    expect(frameState(layout, until).title).toBe(0);
  });

  test('only with enough time before the first line', () => {
    expect(card(3000).titleCard).toBeNull();
  });
});

describe('fonts', () => {
  test('a bundled family maps to its face, others to the installed font, all falling back to Noto Sans', () => {
    expect(cssFamily('Lyra Noto Sans')).toBe('"Noto Sans Variable", sans-serif');
    expect(cssFamily('Lyra Oswald')).toBe('"Oswald Variable", "Noto Sans Variable", sans-serif');
    expect(cssFamily('Mira "Grotesk"')).toBe('"Mira \\"Grotesk\\"", "Noto Sans Variable", sans-serif');
    expect(new Set(BUNDLED_FONTS.map((f) => f.family)).size).toBe(BUNDLED_FONTS.length);
  });

  test('an overlay needs its font upright, italic for backing lines, for all its text', () => {
    const p = project('[Mira]\nhel/lo world\n(ooh)', (d) => (d.meta.artist = 'Theo'));
    const { fonts, text } = overlayFonts(p);

    expect(fonts).toEqual([
      `700 16.00px ${cssFamily('Lyra Noto Sans')}`,
      `italic 700 16.00px ${cssFamily('Lyra Noto Sans')}`,
    ]);
    expect(text.split('\n')).toEqual(['hello world', 'ooh', 'MIRA', 'T', 'Theo']);
    expect(
      overlayFonts(
        produce(p, (d) => {
          d.style.backing.italic = false;
        }),
      ).fonts,
    ).toHaveLength(1);
  });
});
