// Messages between the main thread and the player worklet (stretch-worklet.ts).

export const PLAYER_PROCESSOR = 'lyra-player';

export type StretchEngine = 'finer' | 'faster';

export interface PlayerOptions {
  /** rubberband.wasm bytes; compiled inside the worklet. */
  wasm: ArrayBuffer;
  engine: StretchEngine;
}

/** A stretch of the song in frames, `from` included, `to` not. */
export interface LoopRange {
  from: number;
  to: number;
}

export type PlayerCommand =
  | { type: 'load'; left: Float32Array; right: Float32Array }
  | { type: 'play'; frame: number }
  | { type: 'pause' }
  | { type: 'seek'; frame: number }
  /** Song frames to play over and over, or null to play on. */
  | { type: 'loop'; range: LoopRange | null }
  | { type: 'rate'; rate: number }
  | { type: 'engine'; engine: StretchEngine };

export type PlayerReport =
  | { type: 'ready' }
  | { type: 'loaded'; frames: number }
  /** A command took effect; clock reports reflecting it start with the next quantum. */
  | { type: 'ack'; command: PlayerCommand['type'] }
  | { type: 'clock'; contextTime: number; songFrame: number; rate: number; playing: boolean }
  | { type: 'ended' }
  | { type: 'error'; message: string };
