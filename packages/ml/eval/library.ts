// Finds the songs of a karaoke library laid out as
//   00_Source/<Artist>/<Song>/<name>.flac, <name> (Vocals).flac, <name> (Instrumental).flac
//   01_Projects/<Artist>/<Song>/<name>.rzlrc
// A song counts only if both sides are unambiguous: one .rzlrc, one vocal stem and one original.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

export interface LibrarySong {
  key: string;
  rzlrc: string;
  vocals: string;
  original: string;
}

const AUDIO = /\.(flac|wav|mp3|m4a|ogg|opus)$/i;

async function list(dir: string): Promise<string[]> {
  try {
    return (await readdir(dir)).filter((n) => !n.startsWith('._') && !n.startsWith('.'));
  } catch {
    return [];
  }
}

export async function scanLibrary(root: string): Promise<{ songs: LibrarySong[]; skipped: { key: string; reason: string }[] }> {
  const songs: LibrarySong[] = [];
  const skipped: { key: string; reason: string }[] = [];

  for (const artist of await list(join(root, '01_Projects'))) {
    for (const title of await list(join(root, '01_Projects', artist))) {
      const key = `${artist}/${title}`;
      const project = join(root, '01_Projects', artist, title);
      const source = join(root, '00_Source', artist, title);
      const rzlrc = (await list(project)).filter((n) => n.endsWith('.rzlrc'));
      const audio = (await list(source)).filter((n) => AUDIO.test(n));
      const vocals = audio.filter((n) => /\(vocals\)\.\w+$/i.test(n));
      const originals = audio.filter((n) => !/\((vocals|instrumental)\)\.\w+$/i.test(n));

      if (rzlrc.length === 0) continue;

      if (rzlrc.length > 1) skipped.push({ key, reason: `${rzlrc.length} .rzlrc files` });
      else if (vocals.length !== 1) skipped.push({ key, reason: `${vocals.length} vocal stems` });
      else if (originals.length !== 1) skipped.push({ key, reason: `${originals.length} originals` });
      else songs.push({ key, rzlrc: join(project, rzlrc[0]!), vocals: join(source, vocals[0]!), original: join(source, originals[0]!) });
    }
  }

  songs.sort((a, b) => a.key.localeCompare(b.key));

  return { songs, skipped };
}
