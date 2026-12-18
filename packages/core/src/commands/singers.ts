import type { Command } from '../history/command';
import { singerOf } from '../model/queries';
import type { Font, LineAlign, Singer, WipeColors } from '../model/schema';
import { clearLineTiming, fitsInTrack } from '../timing/tracks';

export function addSinger(singer: Singer): Command {
  return {
    type: 'addSinger',
    label: 'Add singer',
    recipe: (d) => {
      if (!d.singers.some((s) => s.id === singer.id)) d.singers.push(singer);
    },
  };
}

export function renameSinger(id: string, name: string): Command {
  return {
    type: 'renameSinger',
    label: 'Rename singer',
    recipe: (d) => {
      const singer = d.singers.find((s) => s.id === id);

      if (singer) singer.name = name;
    },
  };
}

/** Sets the singer's own colors over the style's; undefined goes back to the style's. */
export function setSingerColors(id: string, colors: Partial<WipeColors> | undefined): Command {
  return {
    type: 'setSingerColors',
    label: 'Change singer colors',
    recipe: (d) => {
      const singer = d.singers.find((s) => s.id === id);

      if (!singer) return;

      if (colors && Object.keys(colors).length > 0) singer.colors = colors;
      else delete singer.colors;
    },
  };
}

/** A change to a singer's box: a value replaces theirs, undefined goes back to the style's. */
export interface SingerBoxPatch {
  /** Merges into their font; a value left undefined goes back to the style's. */
  font?: Partial<Font> | undefined;
  align?: LineAlign | undefined;
  place?: Singer['place'];
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Sets how a singer's box looks and where it is when singers are apart, over the style. */
export function setSingerBox(id: string, patch: SingerBoxPatch): Command {
  return {
    type: 'setSingerBox',
    label: 'place' in patch ? 'Move singer box' : 'Change singer box',
    recipe: (d) => {
      const singer = d.singers.find((s) => s.id === id);

      if (!singer) return;

      if ('font' in patch) {
        const font: Partial<Font> = patch.font ? { ...singer.font, ...patch.font } : {};

        for (const key of Object.keys(font) as (keyof Font)[]) {
          if (font[key] === undefined) delete font[key];
        }

        if (Object.keys(font).length > 0) singer.font = font;
        else delete singer.font;
      }

      if ('align' in patch) {
        if (patch.align) singer.align = patch.align;
        else delete singer.align;
      }

      if ('place' in patch) {
        if (patch.place) singer.place = { x: clamp01(patch.place.x), y: clamp01(patch.place.y) };
        else delete singer.place;
      }
    },
  };
}

/** Removes a singer; their lines go to the first other singer. The last singer can't be removed. */
export function removeSinger(id: string): Command {
  return {
    type: 'removeSinger',
    label: 'Remove singer',
    recipe: (d) => {
      const heir = d.singers.find((s) => s.id !== id);

      if (!heir || !d.singers.some((s) => s.id === id)) return;

      for (const line of d.lines) {
        if (line.singerId === id) line.singerId = heir.id;

        for (const word of line.words)
          for (const s of word.syllables) if (s.singerId === id) delete s.singerId;
      }

      d.singers = d.singers.filter((s) => s.id !== id);
    },
  };
}

/** Gives whole lines to a singer, including syllables another singer sang in them. */
export function setLinesSinger(lineIds: readonly string[], singerId: string): Command {
  return {
    type: 'setLinesSinger',
    label: 'Change singer',
    recipe: (d) => {
      if (!d.singers.some((s) => s.id === singerId)) return;

      const ids = new Set(lineIds);

      for (const line of d.lines) {
        if (!ids.has(line.id)) continue;

        line.singerId = singerId;

        for (const word of line.words) for (const s of word.syllables) delete s.singerId;
      }
    },
  };
}

/**
 * Gives syllables to a singer. A line whose syllables all end up with one singer becomes that
 * singer's line; otherwise the syllables sung by someone other than the line's singer name their own.
 */
export function setSyllablesSinger(syllableIds: readonly string[], singerId: string): Command {
  return {
    type: 'setSyllablesSinger',
    label: 'Change singer',
    recipe: (d) => {
      if (!d.singers.some((s) => s.id === singerId)) return;

      const ids = new Set(syllableIds);

      for (const line of d.lines) {
        const syllables = line.words.flatMap((w) => w.syllables);

        if (!syllables.some((s) => ids.has(s.id))) continue;

        for (const s of syllables) if (ids.has(s.id) && singerOf(s, line) !== singerId) s.singerId = singerId;

        const singers = new Set(syllables.map((s) => singerOf(s, line)));

        if (singers.size === 1 && line.singerId !== singerId) line.singerId = singerId;

        for (const s of syllables) if (s.singerId === line.singerId) delete s.singerId;
      }
    },
  };
}

/**
 * Moves lines to the backing track (or back to the lead). Each track keeps its timing in order, so a
 * moved line whose timing doesn't fit between its new neighbours in that track loses its timing.
 */
export function setLinesBacking(lineIds: readonly string[], backing: boolean): Command {
  return {
    type: 'setLinesBacking',
    label: backing ? 'Mark as backing vocals' : 'Mark as lead vocals',
    recipe: (d) => {
      const ids = new Set(lineIds);
      const moved = d.lines.filter((l) => ids.has(l.id) && (l.backing === true) !== backing);

      for (const line of moved) {
        if (backing) line.backing = true;
        else delete line.backing;
      }

      for (const line of moved) {
        if (!fitsInTrack(d.lines, line)) clearLineTiming(line);
      }
    },
  };
}
