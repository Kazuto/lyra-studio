/// <reference types="vite/client" />

/** The Local Font Access API (Chromium), which TypeScript's DOM types don't have yet. */
interface FontData {
  readonly family: string;
  readonly fullName: string;
  readonly postscriptName: string;
  readonly style: string;
}

interface Window {
  queryLocalFonts?(): Promise<FontData[]>;
}
