// Messages between main and the ML worker (src/ml-worker, a utilityProcess). The worker only reads
// and writes the files named here; main checks every path before sending a job.
import type { AlignOptions, AlignUnit, Normalization, SegmentResult } from '@lyra/ml';

export type MlProvider = 'webgpu' | 'cpu';

export interface AlignSegmentRequest {
  fromMs: number;
  toMs: number;
  units: AlignUnit[];
  continuesLine: boolean;
}

export interface AlignJobRequest {
  jobId: number;
  /** Folder with model.onnx and vocab.json. */
  modelDir: string;
  providers: MlProvider[];
  threads?: number;
  /** 16 kHz mono Float32 PCM of the audio to align to. */
  pcmPath: string;
  /** Where the emissions are cached; reused if it exists. */
  emissionsPath: string;
  windowSec: number;
  contextSec: number;
  normalize: Normalization;
  segments: AlignSegmentRequest[];
  options: AlignOptions;
}

export type MlProgressPhase = 'loading-model' | 'emissions' | 'aligning';

export type ToWorker =
  | { type: 'status'; requestId: number }
  | ({ type: 'align' } & AlignJobRequest)
  | { type: 'cancel'; jobId: number };

export type FromWorker =
  | { type: 'status'; requestId: number; ortVersion: string }
  | { type: 'progress'; jobId: number; phase: MlProgressPhase; done: number; total: number }
  /** `provider` is null when the emissions came from the cache. */
  | { type: 'done'; jobId: number; provider: MlProvider | null; segments: SegmentResult[] }
  | { type: 'failed'; jobId: number; cancelled: boolean; message: string };

/** Emissions cache sidecar, next to the raw Float32 frames. */
export interface EmissionsMeta {
  frames: number;
  vocabSize: number;
}
