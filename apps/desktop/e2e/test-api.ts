// The renderer's test hooks (src/renderer/src/test-hooks.ts), as seen from page.evaluate(). Declared
// here rather than imported, since that module pulls in Vite-only imports.

export interface StretchCheck {
  errorsMs: number[];
  realtimeFactor: number;
}

declare global {
  interface Window {
    __lyraTest: {
      stretchCheck(rate: number, engine: 'finer' | 'faster'): Promise<StretchCheck>;
      /** The clicks heard (output ms, and song ms by the player's clock) playing the click track round a loop. */
      loopCheck(
        rate: number,
        engine: 'finer' | 'faster',
        loop: { fromMs: number; toMs: number },
        times: number,
      ): Promise<{ atMs: number; songMs: number }[]>;
      /** The output of a song and two stems at 0.5, 0.25 and 0.125, mixed by the player worklet at `gains`. */
      mixCheck(gains: { song: number; instrumental: number; vocals: number }): Promise<number>;
      /** The gains of the editor's player, the state of each stem in it, and the editor's balance. */
      mixState(): {
        gains: { song: number; instrumental: number; vocals: number } | null;
        stems: Partial<Record<'instrumental' | 'vocals', 'loading' | 'ready' | 'failed'>>;
        balance: number;
      };
      /** The gain the editor's playback goes out at (volume squared, 0 when muted). */
      outputGain(): Promise<number>;
      timelineStats(): { frames: number; totalMs: number; maxMs: number };
      resetTimelineStats(): void;
      renderBench(
        width: number,
        height: number,
        fps: number,
        seconds: number,
      ): Promise<{ frames: number; drawn: number; fps: number }>;
      renderStills(
        times: number[],
        width: number,
        height: number,
        variant?: {
          style?: Record<string, unknown>;
          paging?: Record<string, unknown>;
          singers?: Record<string, unknown>[];
          background?: Record<string, unknown>;
        },
      ): Promise<string[]>;
      installedFonts(): Promise<string[] | null>;
    };
  }
}
