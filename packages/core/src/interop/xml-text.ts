// Text helpers for the XML that other karaoke programs write. Decoding the bytes is the app's job
// (their encodings vary); these work on the decoded text.

const ENTITIES: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };

export function unescapeXml(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (match, entity: string) => {
    if (entity[0] !== '#') return ENTITIES[entity] ?? match;

    const hex = entity[1] === 'x' || entity[1] === 'X';

    return String.fromCodePoint(hex ? parseInt(entity.slice(2), 16) : Number(entity.slice(1)));
  });
}

export function escapeXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** An attribute's raw value from the inside of a start tag, unescaped, or null. */
export function attribute(tag: string, name: string): string | null {
  const m = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(tag);

  return m ? unescapeXml(m[1]!) : null;
}

/** An element's text content (the first match inside `xml`), unescaped, or null. */
export function elementText(xml: string, name: string): string | null {
  const m = new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml);

  return m ? unescapeXml(m[1]!) : null;
}
