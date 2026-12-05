// The bundled overlay fonts (OFL; see BUNDLED_FONTS in @lyra/render): fontsource's variable faces,
// with every script they cover. The browser fetches only the parts the text needs.
import '@fontsource-variable/inter/wght.css';
import '@fontsource-variable/inter/wght-italic.css';
import '@fontsource-variable/montserrat/wght.css';
import '@fontsource-variable/montserrat/wght-italic.css';
import '@fontsource-variable/noto-sans/wght.css';
import '@fontsource-variable/noto-sans/wght-italic.css';
import '@fontsource-variable/nunito/wght.css';
import '@fontsource-variable/nunito/wght-italic.css';
import '@fontsource-variable/oswald/wght.css';
import '@fontsource-variable/playfair-display/wght.css';
import '@fontsource-variable/playfair-display/wght-italic.css';
import type { Project } from '@lyra/core';
import { bundledFont, overlayFonts } from '@lyra/render';

/** Loads the faces a project's overlay draws with, so laying it out measures them and not a fallback. */
export async function loadProjectFonts(project: Project): Promise<void> {
  const { fonts, text } = overlayFonts(project);

  await Promise.all(fonts.map((font) => document.fonts.load(font, text)));
}

let installed: Promise<string[] | null> | null = null;

/** The families of the fonts installed on the computer, sorted, or null if they can't be listed. */
export function installedFontFamilies(): Promise<string[] | null> {
  installed ??= (async () => {
    try {
      const fonts = (await window.queryLocalFonts?.()) ?? null;

      return fonts && [...new Set(fonts.map((f) => f.family))].sort((a, b) => a.localeCompare(b));
    } catch {
      return null;
    }
  })();

  return installed;
}

/**
 * Whether a family is neither bundled nor installed, so Noto Sans stands in for it. False when the
 * installed fonts can't be listed: there is no telling then.
 */
export async function isFontMissing(family: string): Promise<boolean> {
  if (bundledFont(family)) return false;

  const families = await installedFontFamilies();
  const name = family.toLowerCase();

  return families !== null && !families.some((f) => f.toLowerCase() === name);
}
