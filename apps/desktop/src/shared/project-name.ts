// The name a new project's folder gets from the song: "Artist - Title.lyra". Shared, so the wizard
// can show the name main will give the folder.

export const PROJECT_EXTENSION = '.lyra';
export const UNTITLED = 'Untitled';
const MAX_LENGTH = 120;

/**
 * "Artist - Title" (or just the title), made safe as a folder name on every platform: characters
 * Windows or POSIX forbid become spaces, and Windows' reserved device names get a suffix.
 */
export function projectFolderBase(meta: { title: string; artist: string }): string {
  const clean = (s: string) =>
    s
      .replace(/[<>:"/\\|?*\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  const title = clean(meta.title);
  const artist = clean(meta.artist);
  let base = (artist && title ? `${artist} - ${title}` : title || artist).slice(0, MAX_LENGTH);

  // Windows drops trailing dots and spaces, which would make the folder another one than named.
  base = base.replace(/[. ]+$/, '');

  if (!base) return UNTITLED;

  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(base) ? `${base}_` : base;
}

/** Whether a project folder still has the name a new project starts with ("Untitled 2.lyra"). */
export function isUntitledFolder(name: string): boolean {
  return new RegExp(`^${UNTITLED}( \\d+)?\\${PROJECT_EXTENSION}$`).test(name);
}
