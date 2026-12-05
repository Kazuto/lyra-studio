// YouTube Movie Maker's timed lyrics (.rzlrc), the file KaddaOKTools hands its songs over in.
//
// UTF-16 XML with one or more <Lyric> layers, one after another at the top level. Each
// <item dStartTime dEndTime> is a line, in seconds, and its <text> marks where each piece ends:
// "Sun<10.38>ny <10.72>days " ends "Sun" at 10.38, where "ny" starts, and "<10.38+0.5>" leaves a
// rest, so the next piece starts half a second later. The first piece starts at the line's start,
// the last ends at its end, and whitespace separates words.
//
// The format isn't documented; this follows KaddaOKTools (MIT licensed,
// github.com/KaddaOK/KaddaOKTools) and files YouTube Movie Maker saved. Projects often spread a song
// over several layers: copies of a layer for effects, layers taking every other page so the next
// one can show early, and a layer of backing vocals in parentheses at the top.
import type { IdGen } from '../model/factory';
import type { Line, Ms, Project, WipeColors, Word } from '../model/schema';
import { backingText } from '../syllabify/parse-lyrics';
import { attribute, elementText, escapeXml, unescapeXml } from './xml-text';

export interface RzlrcReport {
  /** Layers that lines came from. */
  layers: number;
  /** Lines left out because another layer has the same line at the same time. */
  duplicates: number;
  backing: number;
  /** Lines whose last syllable was cut back to where the next line in their track starts. */
  trimmed: number;
  /** Lead lines that start while the line before is still being sung, made backing vocals. */
  movedToBacking: number;
  /** Lines that overlap others in both tracks, so they come in untimed. */
  untimed: number;
}

export interface RzlrcLyrics {
  lines: Line[];
  /** The length of the song the lyrics were made for. */
  durationMs: Ms | null;
  /** The first layer's colors and font. */
  colors: Partial<WipeColors>;
  font: string | null;
  background: { color: string | null; image: string | null };
  /** The song, as the file names it (often a Windows path). */
  mediaFile: string | null;
  report: RzlrcReport;
}

interface RawSyllable {
  text: string;
  start: Ms;
  end: Ms;
  wordStart: boolean;
}

interface RawLine {
  syllables: RawSyllable[];
  backing: boolean;
  timed: boolean;
}

const MARKER = /<(\d+(?:\.\d+)?)(?:\+(\d+(?:\.\d+)?))?>/g;

const ms = (seconds: string) => Math.round(Number(seconds) * 1000);

/** The time attribute of a start tag in milliseconds, or null. */
const timeAttribute = (tag: string, name: string) => {
  const value = attribute(tag, name);

  return value !== null && /^\d+(?:\.\d+)?$/.test(value) ? ms(value) : null;
};

/** A BGR color number ("255" is red) as #rrggbb, or null. */
export function bgrColor(value: string | null): string | null {
  if (value === null || !/^\d+$/.test(value)) return null;

  const n = Number(value);
  const hex = (v: number) => v.toString(16).padStart(2, '0');

  return `#${hex(n & 0xff)}${hex((n >> 8) & 0xff)}${hex((n >> 16) & 0xff)}`;
}

/** #rrggbb as a BGR color number. */
export function colorBgr(color: string): number {
  const n = parseInt(color.slice(1, 7), 16);

  return ((n & 0xff) << 16) | (n & 0xff00) | (n >> 16);
}

/** One line's pieces as syllables: each piece between markers, split further at whitespace. */
function itemSyllables(text: string, lineStart: Ms, lineEnd: Ms): RawSyllable[] {
  const parts = text.split(MARKER);
  const syllables: RawSyllable[] = [];
  let start = lineStart;
  let boundary = true;

  for (let k = 0; k < parts.length; k += 3) {
    const piece = parts[k]!;
    const last = k + 3 >= parts.length;
    const end = last ? lineEnd : ms(parts[k + 1]!);
    const tokens = piece.match(/\S+/g) ?? [];

    if (/^\s/.test(piece)) boundary = true;

    // A piece holding several words shares its time between them by length.
    const length = tokens.reduce((n, t) => n + t.length, 0);
    let at = start;
    let used = 0;

    tokens.forEach((token, i) => {
      used += token.length;
      const until = i === tokens.length - 1 ? end : start + Math.round(((end - start) * used) / length);

      syllables.push({ text: token, start: at, end: until, wordStart: boundary || i > 0 });
      at = until;
      boundary = false;
    });

    if (/\s$/.test(piece)) boundary = true;

    if (!last) start = end + (parts[k + 2] ? ms(parts[k + 2]!) : 0);
  }

  // Keep the line in order even if its markers aren't.
  let floor = lineStart;

  for (const s of syllables) {
    s.start = Math.max(s.start, floor);
    s.end = Math.max(s.end, s.start);
    floor = s.end;
  }

  return syllables;
}

const plainText = (syllables: readonly RawSyllable[]) =>
  syllables.map((s, i) => (i > 0 && s.wordStart ? ' ' : '') + s.text).join('');

/** A line wholly in parentheses is backing vocals: the parentheses go, as in typed lyrics. */
function unwrapBacking(syllables: RawSyllable[]): boolean {
  if (backingText(plainText(syllables)) === null) return false;

  const first = syllables[0]!;
  const last = syllables.at(-1)!;

  first.text = first.text.slice(1);
  last.text = last.text.slice(0, -1);

  const kept = syllables.filter((s) => s.text.length > 0);

  if (kept.length > 0) kept[0]!.wordStart = true;

  syllables.splice(0, syllables.length, ...kept);

  return true;
}

/** How a line follows the one before it in its track. */
function follows(previous: RawLine, next: RawLine): 'inOrder' | 'trim' | 'overlap' {
  const last = previous.syllables.at(-1)!;
  const start = next.syllables[0]!.start;

  if (start >= last.end) return 'inOrder';

  return start >= last.start ? 'trim' : 'overlap';
}

/**
 * Reads the timed lines of every layer into one song. Lines another layer already has are left
 * out, the rest are merged by time, and lines in parentheses become backing vocals. Each track
 * stays in order: a line's last syllable is cut back where the next line starts, a lead line that
 * starts while the one before is still being sung becomes backing vocals, and a line that still
 * overlaps comes in untimed.
 */
export function readRzlrc(xml: string, o: { idGen: IdGen; singerId: string }): RzlrcLyrics {
  const report: RzlrcReport = { layers: 0, duplicates: 0, backing: 0, trimmed: 0, movedToBacking: 0, untimed: 0 };
  const seen = new Set<string>();
  const raw: (RawLine & { start: Ms })[] = [];
  let first: { tag: string; body: string } | undefined;

  for (const layer of xml.matchAll(/<Lyric\b([^>]*)>([\s\S]*?)<\/Lyric>/g)) {
    const [, tag, body] = layer as unknown as [string, string, string];
    let used = false;

    first ??= { tag, body };

    for (const item of body.matchAll(/<item\b([^>]*[^/])>\s*<text>([^<]*)<\/text>/g)) {
      const start = timeAttribute(item[1]!, 'dStartTime');
      const end = timeAttribute(item[1]!, 'dEndTime');

      if (start === null || end === null) continue;

      const syllables = itemSyllables(unescapeXml(item[2]!), start, end);

      if (syllables.length === 0) continue;

      // Copies of a layer for effects repeat its lines at the same times.
      const key = `${Math.round(start / 10)}|${plainText(syllables)}`;

      if (seen.has(key)) {
        report.duplicates++;
        continue;
      }

      seen.add(key);

      const backing = unwrapBacking(syllables);

      if (syllables.length === 0) continue;

      raw.push({ start: syllables[0]!.start, syllables, backing, timed: true });
      used = true;
    }

    if (used) report.layers++;
  }

  raw.sort((a, b) => a.start - b.start);

  let lead: RawLine | undefined;

  for (const line of raw) {
    if (line.backing) continue;

    if (lead && follows(lead, line) === 'overlap') {
      line.backing = true;
      report.movedToBacking++;
      continue;
    }

    lead = line;
  }

  for (const backing of [false, true]) {
    let previous: RawLine | undefined;

    for (const line of raw.filter((l) => l.backing === backing)) {
      const order = previous ? follows(previous, line) : 'inOrder';

      if (order === 'overlap') {
        line.timed = false;
        report.untimed++;
        continue;
      }

      if (order === 'trim') {
        previous!.syllables.at(-1)!.end = line.syllables[0]!.start;
        report.trimmed++;
      }

      previous = line;
    }
  }

  const lines = raw.map((line): Line => {
    const words: Word[] = [];

    for (const s of line.syllables) {
      if (s.wordStart || words.length === 0) words.push({ id: o.idGen(), syllables: [] });

      words.at(-1)!.syllables.push({
        id: o.idGen(),
        text: s.text,
        start: line.timed ? s.start : null,
        end: line.timed ? s.end : null,
      });
    }

    return { id: o.idGen(), singerId: o.singerId, ...(line.backing ? { backing: true as const } : {}), words };
  });

  report.backing = lines.filter((l) => l.backing).length;

  const tag = first?.tag ?? '';
  const fontOptions = /<fontoptions\b([^>]*)>/.exec(first?.body ?? '')?.[1] ?? '';
  const colors: Partial<WipeColors> = {};

  const set = (key: keyof WipeColors, value: string | null) => {
    if (value !== null) colors[key] = value;
  };

  set('sungFill', bgrColor(attribute(tag, 'clrOverlayFont')));
  set('sungOutline', bgrColor(attribute(tag, 'clrOverlayEdge')));
  set('unsungFill', bgrColor(attribute(fontOptions, 'clrFont')));
  set('unsungOutline', bgrColor(attribute(fontOptions, 'clrOutline')));

  const nonEmpty = (value: string | null) => (value?.trim() ? value.trim() : null);

  return {
    lines,
    durationMs: timeAttribute(tag, 'dAudioDuration'),
    colors,
    font: nonEmpty(elementText(first?.body ?? '', 'fontname')),
    background: { color: bgrColor(attribute(tag, 'BKColor')), image: nonEmpty(attribute(tag, 'BKImage')) },
    mediaFile: nonEmpty(elementText(first?.body ?? '', 'mediafile')),
    report,
  };
}

/** Seconds as YouTube Movie Maker writes them: rounded to hundredths, without trailing zeros. */
const seconds = (t: Ms) => String(Math.round(t / 10) / 100);

const isFullyTimed = (line: Line) => line.words.every((w) => w.syllables.every((s) => s.start !== null && s.end !== null));

/** A line's <text>: each word followed by a space, and a marker after every syllable but the last. */
function itemText(line: Line, wrap: boolean): string {
  const syllables = line.words.flatMap((w) => w.syllables.map((s, i) => ({ s, wordEnd: i === w.syllables.length - 1 })));
  let text = wrap ? '(' : '';

  syllables.forEach(({ s, wordEnd }, i) => {
    const next = syllables[i + 1]?.s;
    const last = next === undefined;

    text += s.text + (wrap && last ? ')' : '') + (wordEnd ? ' ' : '');

    if (last) return;

    const end = Math.round(s.end! / 10);
    const rest = Math.round(next.start! / 10) - end;

    text += rest > 0 ? `<${seconds(end * 10)}+${seconds(rest * 10)}>` : `<${seconds(end * 10)}>`;
  });

  return text;
}

type Attributes = [string, string | number][];

const zeros = (prefix: string) => Array.from({ length: 10 }, (_, i): [string, number] => [`${prefix}0${i}`, 0]);

const attributes = (list: Attributes) => list.map(([name, value]) => ` ${name}="${escapeXml(String(value))}"`).join('');

/** The attributes every font element has, in the order YouTube Movie Maker writes them. */
function fontAttributes(colors: WipeColors, o: { shade: number; shine: number; efe: number; factors: [number, number, number]; gradient: number }): Attributes {
  return [
    ['bBold', 0],
    ['bVertical', 0],
    ['clrFont', colorBgr(colors.unsungFill)],
    ['clrOutline', colorBgr(colors.unsungOutline)],
    ['clrShade', o.shade],
    ['clrShining', o.shine],
    ['efe', o.efe],
    ['nOutlineFactor', o.factors[0]],
    ['nShadeFactor', o.factors[1]],
    ['nShineFactor', o.factors[2]],
    ['nRotateAngle', 0],
    ['clrGradient', o.gradient],
    ['clrHatch', o.gradient],
    ['eDataType', 0],
    ['eGradientType', 0],
    ['nHatchIndex', 0],
    ['bEnableProjection', 0],
    ['xDelProjection', 6],
    ['yDelProjection', 6],
    ['dTransProjection', 0.4],
    ['bUseInsertColors', 0],
    ...zeros('ics'),
  ];
}

const logFont = (face: string | null, height: number, weight: number): Attributes => [
  ['lfCharSet', 0],
  ['lfClipPrecision', 0],
  ['lfEscapement', 0],
  ...(face !== null ? ([['lfFaceName', face]] as Attributes) : []),
  ['lfHeight', height],
  ['lfItalic', 0],
  ['lfOrientation', 0],
  ['lfOutPrecision', 0],
  ['lfPitchAndFamily', 0],
  ['lfQuality', 0],
  ['lfStrikeOut', 0],
  ['lfUnderline', 0],
  // LOGFONT weights use the same 100–900 scale as CSS.
  ['lfWeight', weight],
  ['lfWidth', 0],
];

interface LayerOptions {
  name: string;
  lines: readonly Line[];
  backing: boolean;
  colors: WipeColors;
  font: string;
  weight: number;
  background: string;
  durationMs: Ms;
  mediaPath: string;
}

/**
 * One <Lyric> layer. Its settings are the ones KaddaOKTools writes for a new file, which YouTube
 * Movie Maker accepts; a backing layer gets a short area across the top, like the "Top" layers
 * people make in it.
 */
function layer(o: LayerOptions): string {
  const area = o.backing ? { enabled: 1, x: 0, y: 0, w: 856, h: 74 } : { enabled: 0, x: 20, y: 20, w: 408, h: 220 };
  const lyric: Attributes = [
    ['bEnableArea', area.enabled],
    ['xArea', area.x],
    ['yArea', area.y],
    ['wArea', area.w],
    ['hArea', area.h],
    ['wRefArea', 856],
    ['hRefArea', 480],
    ['bLoopActionAppear', 1],
    ['bLoopActionDisappear', 0],
    ['n3DAppearIndex', 0],
    ['n3DDisappearIndex', 0],
    ['bLoop3DActionAppear', 0],
    ['bLoop3DActionDisappear', 0],
    ['wordlayout', 0],
    ['ReverseBallInPara', 0],
    ['nTargetResolutionRatio', 0],
    ['bFillActionDuration', 0],
    ['clrOverlayEdge', colorBgr(o.colors.sungOutline)],
    ['clrOverlayFont', colorBgr(o.colors.sungFill)],
    ['clrOverlayShade', 4259584],
    ['clrOverlayShine', 5082312],
    ...zeros('iocs'),
    ['clrOverlayGradient', 0],
    ['clrOverlayHatch', 0],
    ['eAlignType', 8],
    ['nMarginLeft', 20],
    ['nMarginRight', 20],
    ['nMarginTop', 0],
    ['nMarginBottom', 20],
    ['bUseMarginLeft', 1],
    ['bUseMarginTop', 0],
    ['nLineSpace', 5],
    ['nAppearIndex', 6],
    ['nDisappearIndex', 1],
    ['nKaraOKEffectIndex', 0],
    ['eKaraokeScanType', 0],
    ['nTransparencyIndex', 0],
    ['d3DSceneLayoutMaxDisappearDuration', 0],
    ['n3DAlignType', 0],
    ['d3DDepth', 0],
    ['n3DTransparencyNormal', 0],
    ['n3DTransparencyGone', 0],
    ['n3DTransparencyBeing', 0],
    ['bEnable3DMixColorToBeing', 0],
    ['3DMixColor', 0],
    ['3DMixColorOption', 0],
    ['strCurrent3DSceneLayoutPreFile', ''],
    ['dAppearDur', 0],
    ['dDisappearDur', 0.1],
    ['nShowMode', 2],
    ['dAudioDuration', seconds(o.durationMs)],
    ['Text', ''],
    ['LayerName', o.name],
    ['DisableLayer', 0],
    ['bAutoReduceFontToFitScreen', 0],
    ['BKColor', colorBgr(o.background)],
    ['BKImage', ''],
    ['BKImageFillMode', 0],
    ['IncludeBK', 0],
    ['EnableMusic', 1],
    ['BKVideo', ''],
    ['BKVideoFillDurationMode', 0],
    ['BKVStart', 0],
    ['BKVEnd', 1],
    ['BKCropEnable', 0],
    ['BKCropX', 0],
    ['BKCropY', 0],
    ['BKCropW', 0],
    ['BKCropH', 1080],
    ['BKFadeEnable', 0],
    ['BKFadeIn', 0],
    ['BKFadeOut', 0],
    ['bParticleEmissionDensityControlledByAudio', 0],
    ['nCurrentAudioPitch', 0],
    ['LLbEnable', 0],
    ['LLnAlign', 0],
    ['LLnLineInterval', 10],
    ['dDuration', 0],
  ];
  const listFont = [
    ...fontAttributes(o.colors, { shade: 0, shine: 0xffffff, efe: 0, factors: [4, 4, 2], gradient: 0 }),
    ['repeat', 0],
    ...logFont(o.font, 30, o.weight),
  ] as Attributes;
  const options = [
    ...fontAttributes(o.colors, { shade: 0xc0c0c0, shine: 0x808080, efe: 2, factors: [8, 4, 8], gradient: 255 }),
    ...logFont(null, 100, o.weight),
  ] as Attributes;
  const items = o.lines.map((line) => {
    const syllables = line.words.flatMap((w) => w.syllables);
    const item: Attributes = [
      ['dStartTime', seconds(syllables[0]!.start!)],
      ['dEndTime', seconds(syllables.at(-1)!.end!)],
      ['n3DRhythm', 0],
      ['n3DRhythmStyle', 0],
      ['n3DRotateX', 0],
      ['n3DRotateY', 0],
      ['n3DRotateZ', 0],
      ['str3DSceneLayoutFile', ''],
    ];

    return `  <item${attributes(item)}>\r\n    <text>${escapeXml(itemText(line, o.backing))}</text>\r\n  </item>\r\n`;
  });

  return (
    `<Lyric${attributes(lyric)}>\r\n` +
    `  <fontlist bloop="1">\r\n    <font${attributes(listFont)} />\r\n  </fontlist>\r\n` +
    `  <fontoptions${attributes(options)}>\r\n    <fontname>${escapeXml(o.font)}</fontname>\r\n  </fontoptions>\r\n` +
    `  <layervalidtime />\r\n` +
    `  <mediafile>${escapeXml(o.mediaPath)}</mediafile>\r\n` +
    items.join('') +
    `</Lyric>\r\n`
  );
}

/** The font name another program knows: the app's bundled fonts are registered as "Lyra <name>". */
const fontName = (family: string) => family.replace(/^Lyra /, '');

/**
 * The project's timed lines as an .rzlrc: lead lines in one layer and backing vocals, in
 * parentheses, in a second one. Lines that aren't fully timed can't be written and are counted in
 * `skipped`. The text is the file's content; it is saved as UTF-16LE with a byte order mark.
 */
export function writeRzlrc(project: Project, o: { mediaPath: string }): { xml: string; skipped: number } {
  const timed = project.lines.filter(isFullyTimed);
  const lastEnd = Math.max(0, ...timed.map((l) => l.words.at(-1)!.syllables.at(-1)!.end!));
  const shared = {
    colors: project.style.colors,
    font: fontName(project.style.font.family),
    weight: project.style.font.weight,
    background: project.background.color,
    durationMs: project.audio.original?.durationMs ?? lastEnd,
    mediaPath: o.mediaPath,
  };
  const lead = timed.filter((l) => !l.backing);
  const backing = timed.filter((l) => l.backing);
  let xml = '<?xml version="1.0" encoding="utf-16"?>\r\n' + layer({ ...shared, name: 'Lyrics', lines: lead, backing: false });

  if (backing.length > 0) xml += layer({ ...shared, name: 'Backing vocals', lines: backing, backing: true });

  return { xml, skipped: project.lines.length - timed.length };
}
