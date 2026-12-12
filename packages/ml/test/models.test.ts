import { describe, expect, it } from 'vitest';
import { findModel, modelBytes, MODELS } from '../src/models.ts';

describe('model registry', () => {
  it('has unique ids, a model and a vocabulary per entry, pinned and checksummed', () => {
    expect(new Set(MODELS.map((m) => m.id)).size).toBe(MODELS.length);

    for (const model of MODELS) {
      expect(model.files.map((f) => f.name).sort()).toEqual(['model.onnx', 'vocab.json']);

      for (const file of model.files) {
        expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(file.url).toMatch(/^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[0-9a-f]{40}\//);
        expect(file.bytes).toBeGreaterThan(0);
      }

      expect(model.languages.length).toBeGreaterThan(0);
    }
  });

  it('offers a model for English and for German lyrics', () => {
    expect(MODELS.some((m) => m.languages.includes('en'))).toBe(true);
    expect(MODELS.some((m) => m.languages.includes('de'))).toBe(true);
  });

  it('finds models and adds up their download size', () => {
    const base = findModel('wav2vec2-base-960h')!;

    expect(modelBytes(base)).toBe(base.files[0]!.bytes + base.files[1]!.bytes);
    expect(findModel('nope')).toBeUndefined();
  });
});
