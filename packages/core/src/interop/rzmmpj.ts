// YouTube Movie Maker projects (.rzmmpj), as KaddaOKTools sets them up: a timeline whose
// <line eLine=…> tracks hold <item>s, each naming its file in <source>. The track numbers are fixed
// per role, as KaddaOKTools' RzLinesSpec has them. The paths are whatever they were on the computer
// that saved the project, usually absolute Windows paths.
import { attribute, unescapeXml } from './xml-text';

export interface YtmmProjectFiles {
  song?: string;
  instrumental?: string;
  vocals?: string;
  background?: string;
  lyrics?: string;
}

const TRACKS: Record<string, keyof YtmmProjectFiles> = {
  '2': 'song',
  '46': 'instrumental',
  '47': 'vocals',
  '15': 'background',
  '4': 'lyrics',
};

/** The file of each role's track: its first item that names one. */
export function readRzmmpj(xml: string): YtmmProjectFiles {
  const files: YtmmProjectFiles = {};

  for (const line of xml.matchAll(/<line\b([^>]*[^/])>([\s\S]*?)<\/line>/g)) {
    const role = TRACKS[attribute(line[1]!, 'eLine') ?? ''];

    if (role === undefined || files[role] !== undefined) continue;

    for (const source of line[2]!.matchAll(/<source>([^<]*)<\/source>/g)) {
      const path = unescapeXml(source[1]!).trim();

      if (path) {
        files[role] = path;
        break;
      }
    }
  }

  return files;
}
