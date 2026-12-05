// The bytes of XML files other karaoke programs write. YouTube Movie Maker writes UTF-16 with a byte
// order mark, but its projects also turn up as UTF-8 or in the Windows code page while still
// declaring UTF-16, so the bytes decide, not the declaration.

/** Decodes by byte order mark, then as UTF-8 if the bytes are valid UTF-8, else as Windows-1252. */
export function decodeXmlBytes(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes.subarray(2));

  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes.subarray(2));

  // UTF-16 without a byte order mark: ASCII markup leaves every other byte zero.
  if (bytes.length >= 2 && bytes[0] !== 0 && bytes[1] === 0) return new TextDecoder('utf-16le').decode(bytes);

  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** UTF-16LE with a byte order mark, as YouTube Movie Maker writes its files. */
export function encodeUtf16le(text: string): Uint8Array {
  const bytes = new Uint8Array(2 + text.length * 2);

  bytes[0] = 0xff;
  bytes[1] = 0xfe;

  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);

    bytes[2 + 2 * i] = code & 0xff;
    bytes[3 + 2 * i] = code >> 8;
  }

  return bytes;
}
