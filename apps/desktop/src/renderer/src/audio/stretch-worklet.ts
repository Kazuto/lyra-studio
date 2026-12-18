// The player: holds the song PCM (and its stems, mixed in at their gains) and renders it, time-stretched
// by Rubber Band below rate 1. It knows exactly which song frame each output quantum came from and reports
// that to SongClock.
import { RubberBand, RubberBandOption as O } from '@lyra/rubberband';
import { Mixer } from './mixer';
import {
  PLAYER_PROCESSOR,
  type LoopRange,
  type PlayerCommand,
  type PlayerOptions,
  type PlayerReport,
  type StretchEngine,
} from './player-protocol';

// AudioWorkletGlobalScope; TypeScript ships no lib for it.
declare const currentTime: number;
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}
declare function registerProcessor(
  name: string,
  ctor: new (options: { processorOptions: PlayerOptions }) => AudioWorkletProcessor,
): void;

const QUANTUM = 128;
const REPORT_EVERY = 8; // quanta, about 21 ms at 48 kHz
const MAX_BLOCK = 1024; // most frames fed to Rubber Band per call

/** Rubber Band in real-time mode, aligned so output frame k comes from input frame k·rate. */
class Stretcher {
  readonly #rb: RubberBand;
  readonly #state: number;
  readonly #inPtrs: number;
  readonly #outPtrs: number;
  readonly #inBufs: [number, number];
  readonly #outBufs: [number, number];
  #padLeft = 0;
  #discardLeft = 0;

  constructor(rb: RubberBand, sampleRate: number, engine: StretchEngine) {
    this.#rb = rb;
    const options =
      O.ProcessRealTime | O.ThreadingNever | O.ChannelsTogether | (engine === 'finer' ? O.EngineFiner : O.EngineFaster);

    this.#state = rb.c.rubberband_new(sampleRate, 2, options, 1, 1);
    rb.c.rubberband_set_max_process_size(this.#state, MAX_BLOCK);
    const alloc = () => rb.malloc(MAX_BLOCK * 4);

    this.#inBufs = [alloc(), alloc()];
    this.#outBufs = [alloc(), alloc()];
    this.#inPtrs = rb.malloc(8);
    this.#outPtrs = rb.malloc(8);
    rb.writePointers(this.#inPtrs, this.#inBufs);
    rb.writePointers(this.#outPtrs, this.#outBufs);
  }

  /** Frees the stretcher and its buffers in the module's memory. */
  dispose(): void {
    const rb = this.#rb;

    rb.c.rubberband_delete(this.#state);
    [...this.#inBufs, ...this.#outBufs, this.#inPtrs, this.#outPtrs].forEach((p) => rb.free(p));
  }

  /** Starts a new stream at `rate` (0 < rate < 1). */
  reset(rate: number): void {
    const rb = this.#rb;

    rb.c.rubberband_reset(this.#state);
    rb.c.rubberband_set_time_ratio(this.#state, 1 / rate);
    this.#padLeft = rb.c.rubberband_get_preferred_start_pad(this.#state);
    this.#discardLeft = rb.c.rubberband_get_start_delay(this.#state);
  }

  /** Fills `out` with exactly `n` frames, pulling input from `read(frames, left, right)`. */
  render(n: number, outL: Float32Array, outR: Float32Array, read: (l: Float32Array, r: Float32Array) => void): void {
    const rb = this.#rb;
    let written = 0;
    let starved = 0;

    while (written < n) {
      const available = rb.c.rubberband_available(this.#state);

      if (available <= 0) {
        // Never block the audio thread: give up on this quantum (silence) if no output comes.
        if (++starved > 64) break;

        this.#feed(read);
        continue;
      }

      const want = Math.min(available, MAX_BLOCK, this.#discardLeft > 0 ? this.#discardLeft : n - written);
      const got = rb.c.rubberband_retrieve(this.#state, this.#outPtrs, want);

      if (this.#discardLeft > 0) {
        this.#discardLeft -= got;
        continue;
      }

      outL.set(rb.readFloats(this.#outBufs[0], got), written);
      outR.set(rb.readFloats(this.#outBufs[1], got), written);
      written += got;
    }
  }

  #feed(read: (l: Float32Array, r: Float32Array) => void): void {
    const rb = this.#rb;
    const required = rb.c.rubberband_get_samples_required(this.#state);
    const frames = Math.min(MAX_BLOCK, Math.max(required, QUANTUM));
    const l = new Float32Array(frames);
    const r = new Float32Array(frames);
    const pad = Math.min(this.#padLeft, frames);

    this.#padLeft -= pad;

    if (pad < frames) read(l.subarray(pad), r.subarray(pad));

    rb.writeFloats(this.#inBufs[0], l);
    rb.writeFloats(this.#inBufs[1], r);
    rb.c.rubberband_process(this.#state, this.#inPtrs, frames, 0);
  }
}

/** Fades one quantum of output in or out, linearly. */
function ramp(left: Float32Array, right: Float32Array, direction: 'in' | 'out'): void {
  const n = left.length;

  for (let i = 0; i < n; i++) {
    const gain = direction === 'in' ? i / n : (n - 1 - i) / n;

    left[i] = left[i]! * gain;
    right[i] = right[i]! * gain;
  }
}

class Player extends AudioWorkletProcessor {
  readonly #mixer = new Mixer(sampleRate);
  #playing = false;
  #rate = 1;
  /** Song frame where the current stream started, and output frames emitted since. */
  #startFrame = 0;
  #emitted = 0;
  /** Next song frame to feed into the stretcher. */
  #feedFrame = 0;
  #quanta = 0;
  #reportNow = true;
  /**
   * Played over and over: a stream that started before its end goes back to its start on reaching
   * the end. One that started after the end (a seek past the loop) plays on.
   */
  #loop: LoopRange | null = null;
  /** The next quantum follows a jump back to the loop's start, so it fades in. */
  #fadeIn = false;
  #rb: RubberBand | null = null;
  #engine: StretchEngine;
  #stretcher: Stretcher | null = null;

  constructor(options: { processorOptions: PlayerOptions }) {
    super();
    this.#engine = options.processorOptions.engine;
    this.port.onmessage = (e: MessageEvent<PlayerCommand>) => this.#command(e.data);
    WebAssembly.compile(options.processorOptions.wasm)
      .then((module) => RubberBand.instantiate(module))
      .then((rb) => {
        this.#rb = rb;

        if (this.#rate < 1) this.#restart(this.#songFrame);

        this.#post({ type: 'ready' });
      })
      .catch((error: unknown) => this.#post({ type: 'error', message: `Rubber Band failed to load: ${String(error)}` }));
  }

  get #songFrame(): number {
    return this.#startFrame + this.#emitted * this.#rate;
  }

  #command(c: PlayerCommand): void {
    switch (c.type) {
      case 'load':
        this.#mixer.set(c.track, { left: c.left, right: c.right });

        if (c.track === 'song') {
          this.#playing = false;
          this.#restart(0);
        }

        this.#post({ type: 'loaded', track: c.track, frames: c.left.length });
        break;
      case 'unload':
        this.#mixer.set(c.track, null);
        break;
      case 'gains':
        this.#mixer.setGains(c.gains);
        break;
      case 'play':
        this.#restart(c.frame);
        this.#playing = true;
        break;
      case 'pause':
        this.#restart(this.#songFrame);
        this.#playing = false;
        break;
      case 'seek':
        this.#restart(c.frame);
        break;
      case 'loop':
        this.#loop = c.range && c.range.to > c.range.from ? { ...c.range } : null;
        break;
      case 'rate':
        this.#setRate(c.rate);
        break;
      case 'engine':
        this.#engine = c.engine;
        this.#stretcher?.dispose();
        this.#stretcher = null;
        this.#restart(this.#songFrame);
        break;
    }

    this.#reportNow = true;
    this.#post({ type: 'ack', command: c.type });
  }

  /** Carries on from where the song is, which depends on the rate it was played at so far. */
  #setRate(rate: number): void {
    const frame = this.#songFrame;

    this.#rate = Math.min(1, Math.max(0.1, rate));
    this.#restart(frame);
  }

  #restart(frame: number): void {
    this.#startFrame = Math.max(0, Math.min(Math.round(frame), this.#mixer.frames));
    this.#feedFrame = this.#startFrame;
    this.#emitted = 0;

    if (this.#rate < 1 && this.#rb) {
      this.#stretcher ??= new Stretcher(this.#rb, sampleRate, this.#engine);
      this.#stretcher.reset(this.#rate);
    }
  }

  #read = (l: Float32Array, r: Float32Array): void => {
    this.#mixer.read(this.#feedFrame, l, r);
    this.#feedFrame += l.length;
  };

  /** Whether the stream is in the loop (or before it) and has reached its end. */
  get #loopEnded(): boolean {
    const loop = this.#loop;

    return loop !== null && this.#startFrame < loop.to && this.#songFrame >= loop.to;
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const [outL, outR] = outputs[0] as [Float32Array, Float32Array];

    if (this.#playing && this.#loopEnded) {
      this.#restart(this.#loop!.from);
      this.#fadeIn = true;
      this.#reportNow = true;
    }

    if (this.#playing && this.#songFrame >= this.#mixer.frames) {
      this.#playing = false;
      this.#restart(this.#mixer.frames);
      this.#reportNow = true;
      this.#post({ type: 'ended' });
    }

    // Report before rendering: `currentTime` is this quantum's start, which is where #songFrame is.
    if (this.#reportNow || this.#quanta % REPORT_EVERY === 0) {
      this.#report();
      this.#reportNow = false;
    }

    this.#quanta++;

    if (this.#playing) {
      if (this.#rate === 1) {
        this.#read(outL, outR);
        this.#emitted += outL.length;
      } else if (this.#stretcher) {
        this.#stretcher.render(outL.length, outL, outR, this.#read);
        this.#emitted += outL.length;
      }
      // Stretching before Rubber Band has loaded: stay silent and hold position.

      // A quantum on either side of a jump back to the loop's start ramps, so the jump doesn't click.
      if (this.#fadeIn) ramp(outL, outR, 'in');
      else if (this.#loopEnded) ramp(outL, outR, 'out');

      this.#fadeIn = false;
    }

    return true;
  }

  #report(): void {
    this.#post({ type: 'clock', contextTime: currentTime, songFrame: this.#songFrame, rate: this.#rate, playing: this.#playing });
  }

  #post(report: PlayerReport): void {
    this.port.postMessage(report);
  }
}

registerProcessor(PLAYER_PROCESSOR, Player);
