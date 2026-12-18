import wasmUrl from '@lyra/rubberband/rubberband.wasm?url';
import { AUDIO_SAMPLE_RATE } from '../../../shared/audio-format';
import { SONG_ONLY, type StereoPcm } from './mixer';
import {
  PLAYER_PROCESSOR,
  type Gains,
  type PlayerCommand,
  type PlayerReport,
  type StretchEngine,
  type Track,
} from './player-protocol';
import { SongClock } from './song-clock';
import workletUrl from './stretch-worklet.ts?worker&url';

/** Fetches interleaved stereo Float32 PCM (the main-process cache format) as two channels. */
export async function fetchPcm(url: string): Promise<StereoPcm> {
  const response = await fetch(url);

  if (!response.ok) throw new Error(`Could not load audio (${response.status})`);

  const interleaved = new Float32Array(await response.arrayBuffer());
  const frames = interleaved.length / 2;
  const left = new Float32Array(frames);
  const right = new Float32Array(frames);

  for (let i = 0, j = 0; i < frames; i++, j += 2) {
    left[i] = interleaved[j]!;
    right[i] = interleaved[j + 1]!;
  }

  return { left, right };
}

/** One AudioContext (realtime, or offline for tests) with the player worklet loaded. */
export class AudioEngine {
  /** Every player plays through this, so one volume sets them all. */
  private readonly output: GainNode;

  private constructor(
    readonly ctx: BaseAudioContext,
    private readonly wasm: ArrayBuffer,
  ) {
    this.output = ctx.createGain();
    this.output.connect(ctx.destination);
  }

  static async create(ctx: BaseAudioContext = new AudioContext({ sampleRate: AUDIO_SAMPLE_RATE, latencyHint: 'interactive' })) {
    const [wasm] = await Promise.all([
      fetch(wasmUrl).then((r) => r.arrayBuffer()),
      ctx.audioWorklet.addModule(workletUrl),
    ]);

    return new AudioEngine(ctx, wasm);
  }

  createPlayer(engine: StretchEngine): Player {
    const node = new AudioWorkletNode(this.ctx, PLAYER_PROCESSOR, {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
      processorOptions: { wasm: this.wasm, engine },
    });

    node.connect(this.output);

    return new Player(this.ctx, node);
  }

  /** The output gain (0–1) the players are heard at. */
  get gain(): number {
    return this.output.gain.value;
  }

  setGain(gain: number): void {
    const param = this.output.gain;
    const now = this.ctx.currentTime;

    param.cancelScheduledValues(now);

    // Eased in while the context runs, so a change during playback doesn't click; set at once while it is
    // suspended, so the first sound after it starts is already at the new level.
    if (this.ctx.state === 'running') param.setTargetAtTime(gain, now, 0.01);
    else param.setValueAtTime(gain, now);
  }
}

/**
 * A song (and the stems made from it) loaded into a player worklet, with a clock that says what is audible
 * when.
 */
export class Player {
  readonly clock = new SongClock(AUDIO_SAMPLE_RATE);
  /** Rubber Band compiled and ready (playback at rate 1 doesn't need it). */
  readonly ready: Promise<void>;
  /** The song's length; stems play along within it. */
  frames = 0;
  /** The gains set last, which the worklet glides to. */
  gains: Gains = { ...SONG_ONLY };
  onEnded: (() => void) | null = null;
  onError: ((message: string) => void) | null = null;
  #waiters: { match: (r: PlayerReport) => boolean; resolve: () => void }[] = [];

  constructor(
    readonly ctx: BaseAudioContext,
    private readonly node: AudioWorkletNode,
  ) {
    node.port.onmessage = (e: MessageEvent<PlayerReport>) => this.#onReport(e.data);
    this.ready = this.#waitFor((r) => r.type === 'ready');
  }

  get durationMs(): number {
    return (this.frames / AUDIO_SAMPLE_RATE) * 1000;
  }

  /**
   * Moves the PCM into the worklet as `track`: `pcm`'s buffers are detached afterwards. The song goes back to
   * its start; a stem plays along from where playback is, at the gain set for it.
   */
  async load(pcm: StereoPcm, track: Track = 'song'): Promise<void> {
    const frames = pcm.left.length;
    const loaded = this.#waitFor((r) => r.type === 'loaded' && r.track === track);

    if (track === 'song') this.clock.reset();

    this.#send({ type: 'load', track, left: pcm.left, right: pcm.right }, [
      pcm.left.buffer,
      pcm.right.buffer,
    ]);
    await loaded;

    if (track === 'song') this.frames = frames;
  }

  /** Lets go of a stem's PCM. */
  unload(track: Track): void {
    this.#send({ type: 'unload', track });
  }

  /** How loud each track is heard (0–1); the change glides over a few milliseconds. */
  setGains(gains: Gains): void {
    this.gains = { ...gains };
    this.#send({ type: 'gains', gains: this.gains });
  }

  /** Resolves once the worklet has taken the command (before any audio of it is rendered). */
  play(fromMs: number): Promise<void> {
    const started = this.#waitFor((r) => r.type === 'ack' && r.command === 'play');

    this.#send({ type: 'play', frame: msToFrame(fromMs) });

    return this.clock.awaitPlay(started);
  }

  pause(): void {
    this.#send({ type: 'pause' });
  }

  seek(ms: number): void {
    this.#send({ type: 'seek', frame: msToFrame(ms) });
  }

  /** Plays `fromMs`–`toMs` over and over once playback reaches it; null plays on. */
  setLoop(range: { fromMs: number; toMs: number } | null): void {
    this.#send({ type: 'loop', range: range && { from: msToFrame(range.fromMs), to: msToFrame(range.toMs) } });
  }

  setRate(rate: number): void {
    this.#send({ type: 'rate', rate });
  }

  setEngine(engine: StretchEngine): void {
    this.#send({ type: 'engine', engine });
  }

  /** The AudioContext time audible at a performance.now()-based timestamp (e.g. an event's). */
  contextTimeAt(performanceTime: number): number {
    if (!(this.ctx instanceof AudioContext)) return this.ctx.currentTime;

    const ts = this.ctx.getOutputTimestamp();

    if (ts.contextTime !== undefined && ts.performanceTime) {
      return ts.contextTime + (performanceTime - ts.performanceTime) / 1000;
    }

    // No output timestamp yet (nothing played): estimate from the render clock and latencies.
    return this.ctx.currentTime - this.ctx.baseLatency - this.ctx.outputLatency + (performanceTime - performance.now()) / 1000;
  }

  /** Song position (ms) audible at a performance.now()-based timestamp. */
  songMsAt(performanceTime: number): number {
    return this.clock.songMsAt(this.contextTimeAt(performanceTime)) ?? 0;
  }

  /** Song position (ms) heard at a performance.now()-based timestamp; null until the latest play is heard. */
  heardMsAt(performanceTime: number): number | null {
    return this.clock.heardMsAt(this.contextTimeAt(performanceTime));
  }

  dispose(): void {
    this.node.port.onmessage = null;
    this.node.disconnect();
  }

  #send(command: PlayerCommand, transfer: Transferable[] = []): void {
    this.node.port.postMessage(command, transfer);
  }

  #onReport(r: PlayerReport): void {
    if (r.type === 'clock') this.clock.push(r);
    else if (r.type === 'ended') this.onEnded?.();
    else if (r.type === 'error') this.onError?.(r.message);

    this.#waiters = this.#waiters.filter((w) => {
      if (!w.match(r)) return true;

      w.resolve();

      return false;
    });
  }

  #waitFor(match: (r: PlayerReport) => boolean): Promise<void> {
    return new Promise((resolve) => this.#waiters.push({ match, resolve }));
  }
}

function msToFrame(ms: number): number {
  return Math.round((Math.max(0, ms) / 1000) * AUDIO_SAMPLE_RATE);
}
