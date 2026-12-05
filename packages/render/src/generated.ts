// Generated backgrounds follow the singing: they light up as lines and syllables start, and calm
// down while nobody sings. Both come from the timing alone, as functions of t, so the preview and
// the export agree frame for frame, and an exported video shows the singing without the vocals.
import {
  singerTurn,
  turnColors,
  type Generated,
  type GeneratedPattern,
  type Ms,
  type Project,
} from '@lyra/core';
import { singerColors } from './style';

/** When the singing happens, sorted, for looking up any t quickly. */
export interface SingingCues {
  /** The first syllable start of each line. */
  lineStarts: Ms[];
  syllableStarts: Ms[];
  /** When someone sings: each line from its first start to its last end, overlaps merged. */
  spans: [Ms, Ms][];
}

export interface Singing {
  /** 1 while someone sings, 0 while nobody does, easing between. */
  activity: number;
  /** A flash as a line (1) or syllable starts, fading quickly. */
  pulse: number;
}

/** What a generated background looks like at one moment. */
export interface GeneratedFrame {
  pattern: GeneratedPattern;
  /** The pattern's own clock in seconds: song time × speed. */
  time: number;
  base: string;
  colors: [string, string];
  /** How bright the light is: CALM while nobody sings, 1 while someone does, more as a pulse flashes. */
  energy: number;
  pulse: number;
  dim: number;
}

const LINE_PULSE = 1;
const LINE_FADE_MS = 700;
const SYLLABLE_PULSE = 0.35;
const SYLLABLE_FADE_MS = 260;
/** A flash rises this fast, so it doesn't jump in a single frame. */
const ATTACK_MS = 40;
/** The singing eases in this long before a line starts, and out this long after it ends. */
const RISE_MS = 1200;
const FALL_MS = 3000;

/** The light's brightness while nobody sings, and how much a full pulse adds. */
export const CALM = 0.45;
const PULSE_LIGHT = 0.45;

export function singingCues(project: Project): SingingCues {
  const lineStarts: Ms[] = [];
  const syllableStarts: Ms[] = [];
  const lines: [Ms, Ms][] = [];

  for (const line of project.lines) {
    let first = Infinity;
    let last = -Infinity;

    for (const word of line.words) {
      for (const s of word.syllables) {
        if (s.start === null) continue;

        syllableStarts.push(s.start);
        first = Math.min(first, s.start);
        last = Math.max(last, s.end ?? s.start);
      }
    }

    if (first === Infinity) continue;

    lineStarts.push(first);
    lines.push([first, last]);
  }

  const byTime = (a: number, b: number) => a - b;

  lineStarts.sort(byTime);
  syllableStarts.sort(byTime);
  lines.sort((a, b) => a[0] - b[0]);

  const spans: [Ms, Ms][] = [];

  for (const [start, end] of lines) {
    const previous = spans.at(-1);

    if (previous && start <= previous[1]) previous[1] = Math.max(previous[1], end);
    else spans.push([start, end]);
  }

  return { lineStarts, syllableStarts, spans };
}

/** The singing at t. A song without timing has nothing to follow: it counts as sung, without pulses. */
export function singingAt(cues: SingingCues, t: Ms): Singing {
  if (cues.spans.length === 0) return { activity: 1, pulse: 0 };

  const pulse =
    LINE_PULSE * flash(cues.lineStarts, t, LINE_FADE_MS) +
    SYLLABLE_PULSE * flash(cues.syllableStarts, t, SYLLABLE_FADE_MS);

  return { activity: activityAt(cues.spans, t), pulse: Math.min(1, pulse) };
}

/** The flash of the latest starts at or before t; the one before still counts while the next rises. */
function flash(starts: readonly Ms[], t: Ms, fadeMs: number): number {
  const i = lastAtOrBefore(starts.length, (k) => starts[k]!, t);

  const at = (k: number) => {
    if (k < 0) return 0;

    const dt = t - starts[k]!;

    return Math.min(1, dt / ATTACK_MS) * Math.exp(-dt / fadeMs);
  };

  return Math.max(at(i), at(i - 1));
}

function activityAt(spans: readonly [Ms, Ms][], t: Ms): number {
  const i = lastAtOrBefore(spans.length, (k) => spans[k]![0], t);

  if (i >= 0 && t <= spans[i]![1]) return 1;

  const after = i >= 0 ? ease(1 - (t - spans[i]![1]) / FALL_MS) : 0;
  const next = spans[i + 1];
  const before = next ? ease(1 - (next[0] - t) / RISE_MS) : 0;

  return Math.max(after, before);
}

const ease = (x: number) => {
  const c = Math.min(1, Math.max(0, x));

  return c * c * (3 - 2 * c);
};

/** The index of the last of `n` sorted values at or before t, or -1. */
function lastAtOrBefore(n: number, value: (k: number) => number, t: number): number {
  let lo = 0;
  let hi = n;

  while (lo < hi) {
    const mid = (lo + hi) >> 1;

    if (value(mid) <= t) lo = mid + 1;
    else hi = mid;
  }

  return lo - 1;
}

/** The light's colors: the background's own, or the first two singers' sung colors. */
export function generatedColors(project: Project, generated: Generated): [string, string] {
  if (generated.colors) return generated.colors;

  const { style, singers } = project;
  const first = singerColors(style, project, singers[0]!.id).sungFill;
  // With one singer, the color a second singer would get.
  const second = singers[1]
    ? singerColors(style, project, singers[1].id).sungFill
    : turnColors({ sungFill: style.colors.sungFill }, singerTurn(style.colors, 1)).sungFill;

  return [first, second];
}

/** The generated background at t, or null if the background is another kind. */
export function generatedFrame(project: Project, cues: SingingCues, t: Ms): GeneratedFrame | null {
  const background = project.background;

  if (background.kind !== 'generated') return null;

  const g = background.generated;
  const singing = g.followSinging ? singingAt(cues, t) : { activity: 1, pulse: 0 };

  return {
    pattern: g.pattern,
    time: (t / 1000) * g.speed,
    base: background.color,
    colors: generatedColors(project, g),
    energy: CALM + (1 - CALM) * singing.activity + PULSE_LIGHT * singing.pulse,
    pulse: singing.pulse,
    dim: background.dim,
  };
}
