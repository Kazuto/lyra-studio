// Messages between the main thread and the player worklet (stretch-worklet.ts).

export const PLAYER_PROCESSOR = 'lyra-player';

export type StretchEngine = 'finer' | 'faster';

export interface PlayerOptions {
  /** rubberband.wasm bytes; compiled inside the worklet. */
  wasm: ArrayBuffer;
  engine: StretchEngine;
}

export type PlayerCommand =
  | { type: 'load'; left: Float32Array; right: Float32Array }
  | { type: 'play'; frame: number }
  | { type: 'pause' }
  | { type: 'seek'; frame: number }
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
