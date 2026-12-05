import { AUDIO_CHANNELS, PEAK_FRAMES } from '../../shared/audio-format';

const FRAME_BYTES = 4 * AUDIO_CHANNELS;

/**
 * Builds waveform peaks from interleaved stereo Float32 PCM arriving in arbitrary byte chunks
 * (ffmpeg's stdout doesn't respect frame boundaries). Output: Int16 [min, max] of the mono mix per
 * PEAK_FRAMES frames; a final partial block is included.
 */
export class PeakAccumulator {
  #carry = new Uint8Array(0);
  #peaks: number[] = [];
  #min = Infinity;
  #max = -Infinity;
  #inBlock = 0;
  #frames = 0;

  get frames(): number {
    return this.#frames;
  }

  push(chunk: Uint8Array): void {
    let bytes = chunk;

    if (this.#carry.length > 0) {
      bytes = new Uint8Array(this.#carry.length + chunk.length);
      bytes.set(this.#carry);
      bytes.set(chunk, this.#carry.length);
    }

    const usable = bytes.length - (bytes.length % FRAME_BYTES);
    // Copy into a fresh, aligned buffer: Node Buffers are views into a larger pool, often at odd
    // offsets. (Buffer#slice doesn't copy, so copy explicitly.)
    const aligned = new Uint8Array(usable);

    aligned.set(bytes.subarray(0, usable));
    const samples = new Float32Array(aligned.buffer);

    this.#carry = Uint8Array.from(bytes.subarray(usable));

    for (let i = 0; i < samples.length; i += AUDIO_CHANNELS) {
      const mono = (samples[i]! + samples[i + 1]!) / 2;

      if (mono < this.#min) this.#min = mono;

      if (mono > this.#max) this.#max = mono;

      if (++this.#inBlock === PEAK_FRAMES) this.#flushBlock();
    }

    this.#frames += samples.length / AUDIO_CHANNELS;
  }

  finish(): Int16Array {
    if (this.#inBlock > 0) this.#flushBlock();

    return Int16Array.from(this.#peaks);
  }

  #flushBlock(): void {
    this.#peaks.push(toInt16(this.#min), toInt16(this.#max));
    this.#min = Infinity;
    this.#max = -Infinity;
    this.#inBlock = 0;
  }
}

function toInt16(v: number): number {
  return Math.round(Math.max(-1, Math.min(1, v)) * 32767);
}
