// The project model. The Zod schemas are the single source of truth: types are inferred from them,
// and project.json is validated against them on load.
import { z } from 'zod';

export const CURRENT_SCHEMA_VERSION = 2;

/** Integer milliseconds from the start of the original audio. */
const MsSchema = z.number().int().min(0);
const IdSchema = z.string().min(1);
const ColorSchema = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/, 'expected #rrggbb or #rrggbbaa');

export const SUPPORTED_LANGUAGES = ['en', 'de'] as const;
export const LanguageCodeSchema = z.enum(SUPPORTED_LANGUAGES);

export const MediaRefSchema = z.object({
  /** POSIX path relative to the project folder. */
  path: z.string().min(1),
  durationMs: MsSchema,
  sampleRate: z.number().int().positive(),
  channels: z.number().int().positive(),
});

export const WipeColorsSchema = z.object({
  unsungFill: ColorSchema,
  unsungOutline: ColorSchema,
  sungFill: ColorSchema,
  sungOutline: ColorSchema,
});

export const FontSchema = z.object({
  /** CSS family name: a font the app bundles ("Lyra …") or one installed on the computer. */
  family: z.string().min(1),
  weight: z.number().int().min(100).max(900),
  /** Text size as a fraction of the frame height. */
  size: z.number().min(0.02).max(0.3),
});

export const LineAlignSchema = z.enum(['left', 'center', 'right']);

export const SingerSchema = z.object({
  id: IdSchema,
  name: z.string(),
  colors: WipeColorsSchema.partial().optional(),
  /** Their own font over the style's, for their lead lines when singers are apart. */
  font: FontSchema.partial().optional(),
  /** Their own alignment over the style's, when singers are apart. */
  align: LineAlignSchema.optional(),
  /**
   * Where their box is when singers are apart and it was moved, as fractions of the frame. `x` is where
   * its lines line up (their left edge, middle or right edge, by its alignment). `y` is its top in the
   * upper half (a text size above its first baseline) or its last baseline in the lower half, so a
   * bigger text size grows the box away from the frame's edge. Left out, the box stacks with the
   * others at the style's position.
   */
  place: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).optional(),
});

export const SyllableSchema = z
  .object({
    id: IdSchema,
    text: z.string().min(1),
    /** null = not timed yet */
    start: MsSchema.nullable(),
    end: MsSchema.nullable(),
    /** Overrides the line's singer. */
    singerId: IdSchema.optional(),
    /** Reserved for furigana. */
    ruby: z.string().optional(),
  })
  .refine((s) => s.start === null || s.end === null || s.start <= s.end, 'syllable ends before it starts');

export const WordSchema = z.object({ id: IdSchema, syllables: z.array(SyllableSchema).min(1) });
export const LineSchema = z.object({
  id: IdSchema,
  singerId: IdSchema,
  /**
   * Backing vocals: sung over the lead lines, so timed in their own order (a separate track), and
   * shown apart from the lead lines in the style's backing look. Left out for lead lines.
   */
  backing: z.literal(true).optional(),
  words: z.array(WordSchema).min(1),
});

/** Anchored to line IDs rather than times, so overrides survive re-alignment. */
export const PageOverrideSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('breakBefore'), lineId: IdSchema }),
  z.object({ kind: z.literal('noBreakBefore'), lineId: IdSchema }),
  z.object({ kind: z.literal('showAt'), lineId: IdSchema, at: MsSchema }),
  z.object({ kind: z.literal('clearAt'), lineId: IdSchema, at: MsSchema }),
]);

export const PagingSchema = z.object({
  mode: z.enum(['pageSwap', 'rolling']),
  linesPerPage: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
  /** Force a new page after an instrumental gap at least this long. */
  breakOnGapMs: MsSchema,
  /** Show a page this long before its first syllable. */
  leadInMs: MsSchema,
  /** Keep a page this long after its last syllable, unless the next page needs the screen. */
  tailMs: MsSchema,
  /**
   * `apart`: each singer's lead lines go in a box of their own, paged on their own, so one singer's
   * next lines can show while another is still singing. Left out: all lead lines together.
   */
  singers: z.enum(['together', 'apart']).optional(),
  overrides: z.array(PageOverrideSchema),
});

/** How backing-vocal lines look. Their colors are layered over their singer's. */
export const BackingStyleSchema = z.object({
  /** At the top of the frame, or just above the lead lines. */
  position: z.enum(['top', 'aboveLead']),
  /** Text size relative to the lead lines. */
  scale: z.number().min(0.4).max(1.2),
  italic: z.boolean(),
  /** A soft glow in the sung color around the sung part. */
  glow: z.boolean(),
  colors: WipeColorsSchema.partial(),
});

/** The look of the lyrics. Projects keep their own copy, so a project renders the same anywhere. */
export const StyleSchema = z.object({
  /** The preset this style was made from (it may have been changed since). */
  presetId: z.string(),
  font: FontSchema,
  /** Outline thickness as a fraction of the text size. */
  outline: z.number().min(0).max(0.4),
  /** Distance between baselines as a multiple of the text size. */
  lineSpacing: z.number().min(1).max(3),
  /** Space between the lines and the top or bottom edge, as a fraction of the frame height. */
  margin: z.number().min(0).max(0.4),
  /** Minimum free space left and right, as a fraction of the frame width. */
  sideMargin: z.number().min(0).max(0.3),
  /** Where the lead lines sit on the frame. */
  position: z.enum(['bottom', 'center', 'top']),
  /** How the lines line up: on the left or right margin, or centered (left out). */
  align: LineAlignSchema.optional(),
  /** Fade in and out of lines and pages. */
  fadeMs: MsSchema.max(2000),
  /** Each singer's colors default to these. */
  colors: WipeColorsSchema,
  /** How the highlight moves: through each syllable, across each word, or across the whole line. */
  wipe: z.enum(['syllable', 'word', 'line']),
  softEdge: z.boolean(),
  /** Show the singer's name above a line where the singer changes (with more than one singer). */
  singerNames: z.boolean(),
  /** Title and artist at the start, before the first lines appear. */
  titleCard: z.boolean(),
  /** Dots counting down to the first syllable after a gap of at least afterGapMs. */
  countdown: z.object({ enabled: z.boolean(), afterGapMs: MsSchema }),
  backing: BackingStyleSchema,
});

/** A picture in the project folder. */
export const ImageRefSchema = z.object({
  /** POSIX path relative to the project folder. */
  path: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

export const VideoRefSchema = ImageRefSchema.extend({ durationMs: MsSchema });

/** How much darker the background is drawn (0 = as is), so the lyrics stay readable. */
const DimSchema = z.number().min(0).max(0.9);

/** The built-in generated backgrounds. */
export const GENERATED_PATTERNS = ['flow', 'aurora', 'bokeh', 'waves', 'stars'] as const;

/** A background a shader draws as the song plays: light in two colors over the background color. */
export const GeneratedSchema = z.object({
  pattern: z.enum(GENERATED_PATTERNS),
  /** The colors of its light; the first two singers' sung colors when left out. */
  colors: z.tuple([ColorSchema, ColorSchema]).optional(),
  /** How fast it moves: 1 is the pattern's own pace. */
  speed: z.number().min(0.25).max(4),
  /** Lights up as lines and syllables start, and calms down while nobody sings. */
  followSinging: z.boolean(),
});

/**
 * What is behind the lyrics. Pictures and videos fill the frame (cropped to fit); a video loops. A
 * generated background is drawn over the color. `color` stays when another kind is chosen, so
 * switching back restores it.
 */
export const BackgroundSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('color'), color: ColorSchema, dim: DimSchema }),
  z.object({ kind: z.literal('image'), color: ColorSchema, dim: DimSchema, media: ImageRefSchema }),
  z.object({ kind: z.literal('video'), color: ColorSchema, dim: DimSchema, media: VideoRefSchema }),
  z.object({ kind: z.literal('generated'), color: ColorSchema, dim: DimSchema, generated: GeneratedSchema }),
]);

export const ProjectSchema = z
  .object({
    schemaVersion: z.literal(CURRENT_SCHEMA_VERSION),
    meta: z.object({ title: z.string(), artist: z.string(), language: LanguageCodeSchema }),
    audio: z.object({
      original: MediaRefSchema.nullable(),
      instrumental: MediaRefSchema.optional(),
      vocals: MediaRefSchema.optional(),
    }),
    singers: z.array(SingerSchema).min(1),
    lines: z.array(LineSchema),
    paging: PagingSchema,
    style: StyleSchema,
    background: BackgroundSchema,
  })
  .superRefine((p, ctx) => {
    const singers = new Set(p.singers.map((s) => s.id));

    p.lines.forEach((line, i) => {
      if (!singers.has(line.singerId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['lines', i, 'singerId'],
          message: `unknown singer ${line.singerId}`,
        });
      }
    });
  });

export type Ms = number;
export type LanguageCode = z.infer<typeof LanguageCodeSchema>;
export type MediaRef = z.infer<typeof MediaRefSchema>;
export type WipeColors = z.infer<typeof WipeColorsSchema>;
export type Singer = z.infer<typeof SingerSchema>;
export type Syllable = z.infer<typeof SyllableSchema>;
export type Word = z.infer<typeof WordSchema>;
export type Line = z.infer<typeof LineSchema>;
export type PageOverride = z.infer<typeof PageOverrideSchema>;
export type Paging = z.infer<typeof PagingSchema>;
export type PagingSettings = Omit<Paging, 'overrides'>;
export type Font = z.infer<typeof FontSchema>;
export type BackingStyle = z.infer<typeof BackingStyleSchema>;
export type Style = z.infer<typeof StyleSchema>;
export type LineAlign = z.infer<typeof LineAlignSchema>;
export type ImageRef = z.infer<typeof ImageRefSchema>;
export type VideoRef = z.infer<typeof VideoRefSchema>;
export type Generated = z.infer<typeof GeneratedSchema>;
export type GeneratedPattern = Generated['pattern'];
export type Background = z.infer<typeof BackgroundSchema>;
export type Project = z.infer<typeof ProjectSchema>;
