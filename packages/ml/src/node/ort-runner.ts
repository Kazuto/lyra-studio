import * as ort from 'onnxruntime-node';
import type { ModelRunner } from '../emissions.ts';

export type Provider = 'webgpu' | 'cpu';

export interface OrtRunner extends ModelRunner {
  /** The execution provider the session was created with. */
  provider: Provider;
  release(): Promise<void>;
}

export interface OrtRunnerOptions {
  /** Tried in order; the first that can create a session wins. */
  providers: readonly Provider[];
  /** CPU threads; defaults to onnxruntime's choice. */
  threads?: number;
}

export const ORT_VERSION: string = ort.env.versions.node ?? ort.env.versions.common;

/** Opens an ONNX CTC model (input [1, samples] → logits [1, frames, vocab]). */
export async function createOrtRunner(modelPath: string, options: OrtRunnerOptions): Promise<OrtRunner> {
  const errors: string[] = [];

  for (const provider of options.providers) {
    try {
      const session = await ort.InferenceSession.create(modelPath, {
        executionProviders: [provider],
        // onnxruntime rejects an explicit undefined.
        ...(options.threads !== undefined && { intraOpNumThreads: options.threads }),
        // The arena keeps the peak of every window size it has seen, which adds up to gigabytes.
        enableCpuMemArena: false,
      });
      const input = session.inputNames[0]!;
      const output = session.outputNames.includes('logits') ? 'logits' : session.outputNames[0]!;

      return {
        provider,
        async run(samples) {
          const result = await session.run({ [input]: new ort.Tensor('float32', samples, [1, samples.length]) });
          const logits = result[output]!;
          const [, frames, vocabSize] = logits.dims as number[];

          return { logits: logits.data as Float32Array, frames: frames!, vocabSize: vocabSize! };
        },
        release: () => session.release(),
      };
    } catch (e) {
      errors.push(`${provider}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  throw new Error(`Could not load the model (${errors.join('; ')})`);
}
