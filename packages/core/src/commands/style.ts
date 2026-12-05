import type { Command } from '../history/command';
import type { Background, Style } from '../model/schema';
import { styleFromPreset, type Preset } from '../style/presets';

/** Some style values to change. Groups merge into what is there; backing colors are replaced whole. */
export type StylePatch = Partial<Omit<Style, 'font' | 'colors' | 'countdown' | 'backing'>> & {
  font?: Partial<Style['font']>;
  colors?: Partial<Style['colors']>;
  countdown?: Partial<Style['countdown']>;
  backing?: Partial<Style['backing']>;
};

export function setStyle(patch: StylePatch): Command {
  return {
    type: 'setStyle',
    label: 'Change style',
    recipe: (d) => {
      const { font, colors, countdown, backing, ...values } = patch;

      Object.assign(d.style, values);

      if (font) Object.assign(d.style.font, font);

      if (colors) Object.assign(d.style.colors, colors);

      if (countdown) Object.assign(d.style.countdown, countdown);

      if (backing) Object.assign(d.style.backing, backing);
    },
  };
}

/** Replaces the style with a copy of the preset's, and takes its background color and dim. */
export function applyPreset(id: string, preset: Preset): Command {
  return {
    type: 'applyPreset',
    label: `Apply preset “${preset.name}”`,
    recipe: (d) => {
      d.style = styleFromPreset(id, preset);

      if (preset.background) Object.assign(d.background, preset.background);
    },
  };
}

export function setBackground(background: Background): Command {
  return {
    type: 'setBackground',
    label: 'Change background',
    recipe: (d) => {
      d.background = background;
    },
  };
}
