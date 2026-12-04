// The overlay font is bundled (Noto Sans Bold, OFL) so preview, export and golden frames look the
// same on every machine. Latin subset: covers English and German.
import notoSansBold from '@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff2?url';
import { BUNDLED_FONT_FAMILY } from '@lyra/render';

let loading: Promise<void> | null = null;

export function loadOverlayFonts(): Promise<void> {
  loading ??= (async () => {
    const face = new FontFace(BUNDLED_FONT_FAMILY, `url(${notoSansBold})`, { weight: '700' });
    await face.load();
    document.fonts.add(face);
  })();
  return loading;
}
