// Loads rubberband.wasm (upstream Rubber Band built by build/build.sh) and exposes its C API. Runs anywhere
// WebAssembly does, including an AudioWorkletGlobalScope, which has no `performance` or `TextDecoder`.

/** The option flags of rubberband/rubberband-c.h that Lyra Studio uses. */
export const RubberBandOption = {
  ProcessRealTime: 0x00000001,
  ThreadingNever: 0x00010000,
  ChannelsTogether: 0x10000000,
  EngineFaster: 0x00000000,
  EngineFiner: 0x20000000,
} as const;

/** Rubber Band's C API (rubberband/rubberband-c.h); states and buffers are pointers into the module's memory. */
export interface RubberBandC {
  rubberband_new(
    sampleRate: number,
    channels: number,
    options: number,
    timeRatio: number,
    pitchScale: number,
  ): number;
  rubberband_delete(state: number): void;
  rubberband_reset(state: number): void;
  rubberband_set_time_ratio(state: number, ratio: number): void;
  rubberband_get_preferred_start_pad(state: number): number;
  rubberband_get_start_delay(state: number): number;
  rubberband_set_max_process_size(state: number, samples: number): void;
  rubberband_get_samples_required(state: number): number;
  /** `input` points to one float pointer per channel. */
  rubberband_process(state: number, input: number, samples: number, final: number): void;
  rubberband_available(state: number): number;
  /** `output` points to one float pointer per channel. */
  rubberband_retrieve(state: number, output: number, samples: number): number;
}

interface Exports extends RubberBandC {
  memory: WebAssembly.Memory;
  _initialize(): void;
  malloc(bytes: number): number;
  free(pointer: number): void;
}

// WASI error numbers.
const SUCCESS = 0;
const NOSYS = 52;

export class RubberBand {
  readonly c: RubberBandC;
  readonly #exports: Exports;

  private constructor(exports: Exports) {
    this.#exports = exports;
    this.c = exports;
  }

  /** Instantiates a compiled rubberband.wasm. */
  static async instantiate(module: WebAssembly.Module): Promise<RubberBand> {
    let memory: WebAssembly.Memory | null = null;
    const view = () => new DataView(memory!.buffer);
    // Rubber Band prints only warnings and errors, to stderr: collected per line for the console.
    let line = '';

    const imports = {
      env: {
        // Views are made fresh from memory.buffer on every access, so growing needs no action.
        emscripten_notify_memory_growth: () => {},
      },
      wasi_snapshot_preview1: {
        clock_time_get: (_id: number, _precision: bigint, time: number) => {
          view().setBigUint64(time, BigInt(Date.now()) * 1_000_000n, true);

          return SUCCESS;
        },
        fd_write: (fd: number, iovs: number, count: number, written: number) => {
          const v = view();
          let total = 0;

          for (let i = 0; i < count; i++) {
            const pointer = v.getUint32(iovs + i * 8, true);
            const length = v.getUint32(iovs + i * 8 + 4, true);

            if (fd === 1 || fd === 2) {
              for (const byte of new Uint8Array(memory!.buffer, pointer, length)) {
                if (byte !== 10) {
                  line += String.fromCharCode(byte);
                  continue;
                }

                console.warn(`Rubber Band: ${line}`);
                line = '';
              }
            }

            total += length;
          }

          v.setUint32(written, total, true);

          return SUCCESS;
        },
        fd_read: () => NOSYS,
        fd_close: () => NOSYS,
        fd_seek: () => NOSYS,
        environ_sizes_get: (count: number, size: number) => {
          view().setUint32(count, 0, true);
          view().setUint32(size, 0, true);

          return SUCCESS;
        },
        environ_get: () => SUCCESS,
      },
    };
    const instance = await WebAssembly.instantiate(module, imports);
    const exports = instance.exports as unknown as Exports;

    memory = exports.memory;
    exports._initialize();

    return new RubberBand(exports);
  }

  malloc(bytes: number): number {
    return this.#exports.malloc(bytes);
  }

  free(pointer: number): void {
    this.#exports.free(pointer);
  }

  /** Writes 32-bit pointers, e.g. the per-channel buffer list rubberband_process takes. */
  writePointers(at: number, pointers: readonly number[]): void {
    new Uint32Array(this.#exports.memory.buffer, at, pointers.length).set(pointers);
  }

  writeFloats(at: number, samples: Float32Array): void {
    new Float32Array(this.#exports.memory.buffer, at, samples.length).set(samples);
  }

  /** A view of `count` floats at `at`; valid until the module's memory next grows, so copy it out right away. */
  readFloats(at: number, count: number): Float32Array {
    return new Float32Array(this.#exports.memory.buffer, at, count);
  }
}
