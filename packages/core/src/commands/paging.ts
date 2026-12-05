import type { Command } from '../history/command';
import type { Ms } from '../model/schema';

/**
 * Whether a new page starts at this line: always (`break`), never (`join`), or as the automatic
 * rules decide (`auto`).
 */
export function setPageBreak(lineId: string, mode: 'break' | 'join' | 'auto'): Command {
  return {
    type: 'setPageBreak',
    label: { break: 'Start a new page', join: 'Join the page before', auto: 'Reset page break' }[mode],
    recipe: (d) => {
      d.paging.overrides = d.paging.overrides.filter(
        (o) => o.lineId !== lineId || (o.kind !== 'breakBefore' && o.kind !== 'noBreakBefore'),
      );

      if (mode === 'break') d.paging.overrides.push({ kind: 'breakBefore', lineId });

      if (mode === 'join') d.paging.overrides.push({ kind: 'noBreakBefore', lineId });
    },
  };
}

/**
 * When the lines starting with `lineId` (a page, or a line in rolling mode) appear or clear, in
 * place of the computed time; null goes back to the computed time.
 */
export function setPageTime(lineId: string, kind: 'showAt' | 'clearAt', at: Ms | null): Command {
  return {
    type: 'setPageTime',
    label: at === null ? 'Reset page timing' : kind === 'showAt' ? 'Move page start' : 'Move page end',
    recipe: (d) => {
      d.paging.overrides = d.paging.overrides.filter((o) => o.lineId !== lineId || o.kind !== kind);

      if (at !== null) d.paging.overrides.push({ kind, lineId, at: Math.max(0, Math.round(at)) });
    },
  };
}
