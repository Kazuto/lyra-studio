// Messages between the main thread and the player worklet (stretch-worklet.ts).

export const PLAYER_PROCESSOR = 'lyra-player';

export type StretchEngine = 'finer' | 'faster';

export interface PlayerOptions {
  /** rubberband.wasm bytes; compiled inside the worklet. */
  wasm: ArrayBuffer;
  engine: StretchEngine;
}

/**
 * What a player holds: the song, which sets its length, and the stems made from it, mixed in at their gains
 * before stretching, so they all play on one clock.
 */
export const TRACKS = ['song', 'instrumental', 'vocals'] as const;

export type Track = (typeof TRACKS)[number];

/** How loud each track is mixed in (0–1). */
export type Gains = Record<Track, number>;

/** A stretch of the song in frames, `from` included, `to` not. */
export interface LoopRange {
  from: number;
  to: number;
}

export type PlayerCommand =
  /** Loading the song goes back to its start; a stem comes in where playback is. */
  | { type: 'load'; track: Track; left: Float32Array; right: Float32Array }
  | { type: 'unload'; track: Track }
  /** Each track's gain, reached over a few milliseconds so a change doesn't click. */
  | { type: 'gains'; gains: Gains }
  | { type: 'play'; frame: number }
  | { type: 'pause' }
  | { type: 'seek'; frame: number }
  /** Song frames to play over and over, or null to play on. */
  | { type: 'loop'; range: LoopRange | null }
  | { type: 'rate'; rate: number }
  | { type: 'engine'; engine: StretchEngine };

export type PlayerReport =
  | { type: 'ready' }
  | { type: 'loaded'; track: Track; frames: number }
  /** A command took effect; clock reports reflecting it start with the next quantum. */
  | { type: 'ack'; command: PlayerCommand['type'] }
  | { type: 'clock'; contextTime: number; songFrame: number; rate: number; playing: boolean }
  | { type: 'ended' }
  | { type: 'error'; message: string };
