// The render queue as the renderer sees it: the videos main renders one after another, and how far
// the current one is.
import type { ExportOptions, ExportProgress } from './export-job';

export type QueueItemState = 'waiting' | 'rendering' | 'done' | 'failed' | 'cancelled';

export interface QueueItem {
  id: string;
  /** The project folder. */
  folder: string;
  /** The project's name, for the list. */
  name: string;
  options: ExportOptions;
  /** Where the video goes. */
  outPath: string;
  /** The video's length: the track under it. */
  durationMs: number;
  state: QueueItemState;
  error?: string;
  /** How long the render took, once done. */
  seconds?: number;
  /** The size of the finished video. */
  bytes?: number;
}

export interface QueueState {
  /** Paused: the current render finishes, the next one doesn't start. */
  paused: boolean;
  items: QueueItem[];
}

export interface QueueProgress extends ExportProgress {
  id: string;
}

/** What adding projects from their folders did. */
export interface QueueAddProjectsResult {
  added: number;
  skipped: { name: string; reason: string }[];
}
