// The project model. The Zod schemas are the single source of truth: types are inferred from them,
// and project.json is validated against them on load.
import { z } from 'zod';

export const CURRENT_SCHEMA_VERSION = 1;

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

export const SingerSchema = z.object({
  id: IdSchema,
  name: z.string(),
  colors: WipeColorsSchema.partial().optional(),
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
export const LineSchema = z.object({ id: IdSchema, singerId: IdSchema, words: z.array(WordSchema).min(1) });

/** Anchored to line IDs rather than times, so overrides survive re-alignment. */
export const PageOverrideSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('breakBefore'), lineId: IdSchema }),
  z.object({ kind: z.literal('noBreakBefore'), lineId: IdSchema }),
  z.object({ kind: z.literal('showAt'), lineId: IdSchema, at: MsSchema }),
  z.object({ kind: z.literal('clearAt'), lineId: IdSchema, at: MsSchema }),
]);

export const PagingSchema = z.object({
  mode: z.enum(['pageSwap', 'rolling']),
  linesPerPage: z.union([z.literal(2), z.literal(3), z.literal(4)]),
  /** Force a new page after an instrumental gap at least this long. */
  breakOnGapMs: MsSchema,
  /** Show a page this long before its first syllable. */
  leadInMs: MsSchema,
  /** Keep a page this long after its last syllable, unless the next page needs the screen. */
  tailMs: MsSchema,
  overrides: z.array(PageOverrideSchema),
});

// M3 turns this into a discriminated union with image and video backgrounds.
export const BackgroundSchema = z.object({ kind: z.literal('color'), color: ColorSchema });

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
    themeId: IdSchema,
    background: BackgroundSchema,
  })
  .superRefine((p, ctx) => {
    const singers = new Set(p.singers.map((s) => s.id));

    p.lines.forEach((line, i) => {
      if (!singers.has(line.singerId)) {
        ctx.addIssue({ code: 'custom', path: ['lines', i, 'singerId'], message: `unknown singer ${line.singerId}` });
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
export type Background = z.infer<typeof BackgroundSchema>;
export type Project = z.infer<typeof ProjectSchema>;
