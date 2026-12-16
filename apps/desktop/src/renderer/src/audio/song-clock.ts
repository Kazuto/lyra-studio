/** What the player worklet reports: at `contextTime`, output was at song frame `songFrame`. */
export interface ClockReport {
  contextTime: number;
  songFrame: number;
  rate: number;
  playing: boolean;
}

const HISTORY_SECONDS = 2;

/**
 * Maps AudioContext time to song time. Keeps a short history of worklet reports, so a tap that
 * happened just before a seek or rate change still maps through the report that was current then.
 */
export class SongClock {
  #reports: ClockReport[] = [];

  /** `historySeconds`: how far back reports are kept. */
  constructor(
    readonly sampleRate: number,
    private readonly historySeconds = HISTORY_SECONDS,
  ) {}

  push(report: ClockReport): void {
    // A report earlier than ones we hold means the context restarted; drop the stale future.
    while (this.#reports.length && this.#reports.at(-1)!.contextTime > report.contextTime) this.#reports.pop();

    this.#reports.push(report);
    const horizon = report.contextTime - this.historySeconds;

    while (this.#reports.length > 1 && this.#reports[1]!.contextTime <= horizon) this.#reports.shift();
  }

  reset(): void {
    this.#reports = [];
  }

  get latest(): ClockReport | undefined {
    return this.#reports.at(-1);
  }

  /** Song position in ms audible at `contextTime`; null before the first report. */
  songMsAt(contextTime: number): number | null {
    let r = this.#reports[0];

    if (!r) return null;

    for (const candidate of this.#reports) {
      if (candidate.contextTime > contextTime) break;

      r = candidate;
    }

    const frames = r.playing ? r.songFrame + (contextTime - r.contextTime) * this.sampleRate * r.rate : r.songFrame;

    return (frames / this.sampleRate) * 1000;
  }
}
