// Presets: named styles to start from. Applying one copies it into the project, so a project never
// depends on a preset still existing. The built-in ones are the JSON files next to this; the app
// keeps the user's own as JSON in the same shape.
import { z } from 'zod';
import { BackgroundSchema, StyleSchema, type Style } from '../model/schema';
import classic from './presets/classic.json';
import lantern from './presets/lantern.json';
import neon from './presets/neon.json';
import paper from './presets/paper.json';

export const PresetSchema = z.object({
  name: z.string().trim().min(1).max(60),
  style: StyleSchema.omit({ presetId: true }),
  /** The background color (and dim) that goes with the style; pictures and videos stay. */
  background: BackgroundSchema.options[0].omit({ kind: true }).optional(),
});

export type Preset = z.infer<typeof PresetSchema>;

export interface NamedPreset {
  id: string;
  preset: Preset;
  builtIn: boolean;
}

export const BUILT_IN_PRESETS: readonly NamedPreset[] = Object.entries({ classic, lantern, neon, paper }).map(
  ([id, json]) => ({
    id,
    preset: PresetSchema.parse(json),
    builtIn: true,
  }),
);

export const DEFAULT_PRESET_ID = 'classic';

/** A fresh copy of a preset's style, marked as made from it. */
export function styleFromPreset(id: string, preset: Preset): Style {
  return { presetId: id, ...(JSON.parse(JSON.stringify(preset.style)) as Omit<Style, 'presetId'>) };
}

/** The style new projects get, and that projects from before styles existed migrate to. */
export function defaultStyle(): Style {
  return styleFromPreset(DEFAULT_PRESET_ID, BUILT_IN_PRESETS.find((p) => p.id === DEFAULT_PRESET_ID)!.preset);
}

/** Whether the style still matches the preset it was made from. */
export function matchesPreset(style: Style, preset: Preset): boolean {
  const { presetId: _, ...values } = style;

  return JSON.stringify(sortKeys(values)) === JSON.stringify(sortKeys(preset.style));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);

  if (value === null || typeof value !== 'object') return value;

  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([k, v]) => [k, sortKeys(v)]),
  );
}
