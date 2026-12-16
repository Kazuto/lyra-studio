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
  /** Counts plays, so one overtaken by the next doesn't mark where it started. */
  #plays = 0;
  /** The last report from before the latest play, or null while that play is on its way to the worklet. */
  #playedAfter: number | null = -Infinity;

  /** `historySeconds`: how far back reports are kept. */
  constructor(
    readonly sampleRate: number,
    private readonly historySeconds = HISTORY_SECONDS,
  ) {}

  push(report: ClockReport): void {
    // A report earlier than ones we hold means the context restarted; drop the stale future.
    while (this.#reports.length && this.#reports.at(-1)!.contextTime > report.contextTime) this.#reports.pop();

    if (this.#playedAfter !== null && this.#playedAfter > report.contextTime) this.#playedAfter = -Infinity;

    this.#reports.push(report);
    const horizon = report.contextTime - this.historySeconds;

    while (this.#reports.length > 1 && this.#reports[1]!.contextTime <= horizon) this.#reports.shift();
  }

  reset(): void {
    this.#reports = [];
    this.#playedAfter = -Infinity;
  }

  /**
   * Follows a play command to the worklet; `taken` resolves when the worklet has taken it, before the
   * first report of what it plays. See `heardMsAt`.
   */
  async awaitPlay(taken: Promise<void>): Promise<void> {
    const play = ++this.#plays;

    this.#playedAfter = null;
    await taken;

    if (play === this.#plays) this.#playedAfter = this.latest?.contextTime ?? -Infinity;
  }

  get latest(): ClockReport | undefined {
    return this.#reports.at(-1);
  }

  /** Song position in ms audible at `contextTime`; null before the first report. */
  songMsAt(contextTime: number): number | null {
    const r = this.#reportAt(contextTime);

    return r ? this.#msAt(r, contextTime) : null;
  }

  /**
   * Like `songMsAt`, but null until what the latest play started is heard. For an output latency after
   * it starts, the speakers still play what came before, and the reports say where the song was then.
   */
  heardMsAt(contextTime: number): number | null {
    const r = this.#reportAt(contextTime);

    if (!r || this.#playedAfter === null || r.contextTime <= this.#playedAfter) return null;

    return this.#msAt(r, contextTime);
  }

  /** The report `contextTime` maps through: the latest at or before it, else the oldest held. */
  #reportAt(contextTime: number): ClockReport | undefined {
    let r = this.#reports[0];

    for (const candidate of this.#reports) {
      if (candidate.contextTime > contextTime) break;

      r = candidate;
    }

    return r;
  }

  #msAt(r: ClockReport, contextTime: number): number {
    const frames = r.playing ? r.songFrame + (contextTime - r.contextTime) * this.sampleRate * r.rate : r.songFrame;

    return (frames / this.sampleRate) * 1000;
  }
}
