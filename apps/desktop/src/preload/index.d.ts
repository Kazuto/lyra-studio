import type { ExportWindowApi } from '../shared/export-job';
import type { LyraApi } from '../shared/ipc-contract';

declare global {
  interface Window {
    /** Editor windows (preload/index.ts). */
    lyra: LyraApi;
    /** The hidden export window (preload/export.ts). */
    lyraExport: ExportWindowApi;
  }
}
