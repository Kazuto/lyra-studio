export const PRODUCT_NAME = 'Lyra Studio';

export * from './model/schema';
export * from './model/factory';
export * from './model/queries';
export * from './schema/migrations';
export * from './schema/serialize';
export type { Command } from './history/command';
export type { HistoryEntry } from './history/merge-patches';
export { History, type HistoryListener } from './history/history';
export * from './commands/timing';
export * from './commands/lyrics';
export * from './commands/project';
export { MIN_SYLLABLE_MS } from './timing/constraints';
export * from './tap/tap';
export * from './paging/paging';
export { parseLyrics } from './syllabify/parse-lyrics';
export { lyricsText, toggleSplitAt } from './syllabify/edit';
export { suggestSyllables } from './syllabify/hyphenate';
