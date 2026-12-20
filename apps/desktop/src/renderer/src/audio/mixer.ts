// The tracks of a player (the song and its stems) and the gains they are mixed at. Runs in the player
// worklet, before the stretcher, so every track plays on the song's clock.
import { TRACKS, type Gains, type Track } from './player-protocol';

/** How long a gain takes to glide all the way from 0 to 1 or back (s): long enough not to click. */
const GLIDE_SECONDS = 0.02;

export interface StereoPcm {
  left: Float32Array;
  right: Float32Array;
}

/** Only the song, as it is: what a player plays until it is told otherwise. */
export const SONG_ONLY: Gains = { song: 1, instrumental: 0, vocals: 0 };

export class Mixer {
  readonly #pcm: Partial<Record<Track, StereoPcm>> = {};
  readonly #gain: Gains = { ...SONG_ONLY };
  readonly #target: Gains = { ...SONG_ONLY };
  /** Most a gain moves in one frame. */
  readonly #step: number;

  constructor(sampleRate: number) {
    this.#step = 1 / (GLIDE_SECONDS * sampleRate);
  }

  /** The song's length in frames, which is the player's; 0 without a song. */
  get frames(): number {
    return this.#pcm.song?.left.length ?? 0;
  }

  /** The gains right now, part of the way to the ones set last while they glide. */
  get gains(): Gains {
    return { ...this.#gain };
  }

  /** Puts `pcm` in `track`, or empties it. */
  set(track: Track, pcm: StereoPcm | null): void {
    if (pcm) this.#pcm[track] = pcm;
    else delete this.#pcm[track];
  }

  /** The gains to glide to, each within 0–1. */
  setGains(gains: Gains): void {
    for (const t of TRACKS) this.#target[t] = Math.min(1, Math.max(0, gains[t] || 0));
  }

  /**
   * Fills `left` and `right` with the mix from song frame `from` on. A track shorter than the song is silent
   * past its end; a gain gliding to its target moves frame by frame, also for a track that isn't loaded.
   */
  read(from: number, left: Float32Array, right: Float32Array): void {
    const n = left.length;

    left.fill(0);
    right.fill(0);

    for (const t of TRACKS) {
      const pcm = this.#pcm[t];
      const target = this.#target[t];
      let gain = this.#gain[t];
      const end = pcm ? Math.min(n, pcm.left.length - from) : 0;

      if (gain === target) {
        if (gain === 0) continue;

        for (let i = 0; i < end; i++) {
          left[i] = left[i]! + gain * pcm!.left[from + i]!;
          right[i] = right[i]! + gain * pcm!.right[from + i]!;
        }

        continue;
      }

      for (let i = 0; i < n; i++) {
        gain = gain < target ? Math.min(target, gain + this.#step) : Math.max(target, gain - this.#step);

        if (i < end) {
          left[i] = left[i]! + gain * pcm!.left[from + i]!;
          right[i] = right[i]! + gain * pcm!.right[from + i]!;
        }
      }

      this.#gain[t] = gain;
    }
  }
}
