// `hyphen` ships CommonJS without types or an exports map; these are the parts core uses.
interface HyphenPackage {
  hyphenateSync(text: string, options?: { hyphenChar?: string; minWordLength?: number }): string;
}

declare module 'hyphen/en-us/index.js' {
  const hyphen: HyphenPackage;
  export default hyphen;
}

declare module 'hyphen/de-1996/index.js' {
  const hyphen: HyphenPackage;
  export default hyphen;
}
