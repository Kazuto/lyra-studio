// A CTC model's output vocabulary, as in its vocab.json ({ "<pad>": 0, "|": 4, "A": 5, … }).

export interface VocabSpec {
  /** The CTC blank token, e.g. "<pad>". */
  blank: string;
  /** The token between words, e.g. "|"; omit if the model has none. */
  wordSeparator?: string;
}

export interface Vocab {
  size: number;
  blank: number;
  wordSeparator: number | null;
  /** Token id of each single-character entry (letters, apostrophe, …), in the model's case. */
  chars: ReadonlyMap<string, number>;
  /** The letters are uppercase (wav2vec2-base-960h) rather than lowercase (most XLSR fine-tunes). */
  upper: boolean;
}

export function parseVocab(entries: Readonly<Record<string, number>>, spec: VocabSpec): Vocab {
  const blank = entries[spec.blank];

  if (blank === undefined) throw new Error(`vocabulary has no blank token "${spec.blank}"`);

  const separator = spec.wordSeparator === undefined ? undefined : entries[spec.wordSeparator];

  if (spec.wordSeparator !== undefined && separator === undefined) {
    throw new Error(`vocabulary has no word separator "${spec.wordSeparator}"`);
  }

  const chars = new Map<string, number>();
  let upper = 0;
  let lower = 0;

  for (const [key, id] of Object.entries(entries)) {
    if ([...key].length !== 1 || id === blank || id === separator) continue;

    chars.set(key, id);

    if (key !== key.toLowerCase()) upper++;
    else if (key !== key.toUpperCase()) lower++;
  }

  return {
    size: Math.max(...Object.values(entries)) + 1,
    blank,
    wordSeparator: separator ?? null,
    chars,
    upper: upper > lower,
  };
}
