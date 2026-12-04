// The alignment models the app can download, pinned to a revision and checked by sha256. Which
// models ship, and their tuning, is decided by the library evaluation (packages/ml/eval).

export interface ModelFile {
  /** Name in the installed model folder. */
  name: 'model.onnx' | 'vocab.json';
  url: string;
  sha256: string;
  bytes: number;
}

export interface ModelInfo {
  id: string;
  name: string;
  /** Lyrics languages it is meant for (ISO 639-1). */
  languages: readonly string[];
  license: string;
  /** Where it comes from, shown before downloading. */
  source: string;
  files: readonly ModelFile[];
  /** Added to every aligned time: how far the model's onsets typically are ahead of the sung ones. */
  onsetOffsetMs: number;
  /** How long a line's last syllable lasts after its last sung character (see AlignOptions). */
  lineTailMs: number;
  /** Runs on the CPU even when a GPU is available: int8 models are several times slower on WebGPU. */
  cpuOnly?: boolean;
}

const BASE_960H = 'https://huggingface.co/onnx-community/wav2vec2-base-960h-ONNX/resolve/729c1a6730fb549c20a1c73a3d3f96f11020225e';
// Our own int8 conversions (spikes/ml-feasibility/python: export_w2v2.py, then quantize_w2v2.py), with a
// model card that credits the original authors.
const LYRA_MODELS = 'https://huggingface.co/thkzt/lyra-studio-models/resolve/9cfdaca319485b2f86bd4aa3d4ad93f0aae01939';

/** In order of preference: the first model for a lyrics language is its default. */
export const MODELS: readonly ModelInfo[] = [
  {
    id: 'wav2vec2-large-960h-lv60-self',
    name: 'wav2vec2 large (English)',
    languages: ['en'],
    license: 'Apache-2.0',
    source: 'https://huggingface.co/facebook/wav2vec2-large-960h-lv60-self',
    files: [
      {
        name: 'model.onnx',
        url: `${LYRA_MODELS}/wav2vec2-large-960h-lv60-self-int8/model.onnx`,
        sha256: '2ec69e8dbd595d15b5abfe8c6a788965dc404c800c43ebcb08c03dc77211668e',
        bytes: 355_050_766,
      },
      {
        name: 'vocab.json',
        url: `${LYRA_MODELS}/wav2vec2-large-960h-lv60-self-int8/vocab.json`,
        sha256: '19727f8944fe6459fc3f240ae2c198395b740f6a029bd23e06656266b83bcf64',
        bytes: 291,
      },
    ],
    onsetOffsetMs: -50,
    lineTailMs: 200,
    cpuOnly: true,
  },
  {
    id: 'wav2vec2-base-960h',
    name: 'wav2vec2 base (English, lighter)',
    languages: ['en'],
    license: 'Apache-2.0',
    source: 'https://huggingface.co/facebook/wav2vec2-base-960h',
    files: [
      {
        name: 'model.onnx',
        url: `${BASE_960H}/onnx/model.onnx`,
        sha256: '00b7cc69516c1ab63c429e63a2b543e4d42bb77441ec5b98ee935de175b00de1',
        bytes: 377_911_891,
      },
      {
        name: 'vocab.json',
        url: `${BASE_960H}/vocab.json`,
        sha256: '4178db26b3c7570f6a47f14ac6a1c7b32950b8c2800fb097287e53776934f1c5',
        bytes: 358,
      },
    ],
    onsetOffsetMs: -50,
    lineTailMs: 200,
  },
  {
    id: 'wav2vec2-large-xlsr-53-german',
    name: 'wav2vec2 large XLSR-53 (German)',
    languages: ['de'],
    license: 'Apache-2.0',
    source: 'https://huggingface.co/jonatasgrosman/wav2vec2-large-xlsr-53-german',
    files: [
      {
        name: 'model.onnx',
        url: `${LYRA_MODELS}/wav2vec2-large-xlsr-53-german-int8/model.onnx`,
        sha256: '2fc125830630f5047e58d7d3dcaf9f0c4c3005b27f34fd87833ab0e7599c4b41',
        bytes: 355_056_934,
      },
      {
        name: 'vocab.json',
        url: `${LYRA_MODELS}/wav2vec2-large-xlsr-53-german-int8/vocab.json`,
        sha256: '31d0914432f4492a24ce83abfd767421844afe5cef20346a48c6c877dee28378',
        bytes: 350,
      },
    ],
    onsetOffsetMs: 0,
    lineTailMs: 0,
    cpuOnly: true,
  },
];

export function findModel(id: string, models: readonly ModelInfo[] = MODELS): ModelInfo | undefined {
  return models.find((m) => m.id === id);
}

export function modelBytes(model: ModelInfo): number {
  return model.files.reduce((sum, f) => sum + f.bytes, 0);
}
