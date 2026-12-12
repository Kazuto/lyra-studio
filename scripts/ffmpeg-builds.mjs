// The static GPL ffmpeg builds the app bundles, pinned per target (<platform>-<arch>) with their checksums:
// scripts/fetch-ffmpeg.mjs downloads them, scripts/third-party-notices.mjs names them.

// BtbN FFmpeg-Builds, release/9.1 branch, GPL variant. Hashes from the release's checksums.sha256.
const BTBN = 'https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/autobuild-2026-11-30-12-45';
// Martin Riedl's build server, release 9.1, static (Apple Silicon). Hashes from its .sha256 files.
const RIEDL = 'https://ffmpeg.martin-riedl.de/download/macos/arm64/1795207104_9.1';

/**
 * `archives`: what to download. `layout`: "btbn" is one archive with bin/<binary> and LICENSE.txt, "flat" one
 * archive per binary with nothing else (the licence then is the GPL-3.0 text of the repository's LICENSE).
 * `ffmpeg`: the FFmpeg version built, as `git describe` names it (the commit after the "g").
 */
export const FFMPEG_BUILDS = {
  'linux-x64': {
    ffmpeg: 'n9.1-7-gb19b76de55',
    builder: 'BtbN FFmpeg-Builds',
    buildScripts: 'https://github.com/FFmpeg-Builds/FFmpeg-Builds',
    archives: [
      {
        url: `${BTBN}/ffmpeg-n9.1-7-gb19b76de55-linux64-gpl-9.1.tar.xz`,
        sha256: '1baa4ab43583a6c9882e7c7e61ed3bf16f8f09254c9a4265d616c30fe1fdf173',
      },
    ],
    layout: 'btbn',
    binaries: ['ffmpeg', 'ffprobe'],
  },
  'win32-x64': {
    ffmpeg: 'n9.1-7-gb19b76de55',
    builder: 'BtbN FFmpeg-Builds',
    buildScripts: 'https://github.com/FFmpeg-Builds/FFmpeg-Builds',
    archives: [
      {
        url: `${BTBN}/ffmpeg-n9.1-7-gb19b76de55-win64-gpl-9.1.zip`,
        sha256: '9eed0a1d7afe36f2ecb44c03104a545c62ef87cc017f7d862ea18bffe0204a14',
      },
    ],
    layout: 'btbn',
    binaries: ['ffmpeg.exe', 'ffprobe.exe'],
  },
  'darwin-arm64': {
    ffmpeg: 'n9.1',
    builder: 'Martin Riedl’s FFmpeg Build Server',
    buildScripts: 'https://git.martin-riedl.de/ffmpeg/build-script',
    archives: [
      {
        url: `${RIEDL}/ffmpeg.zip`,
        sha256: '1f66e9a690a7f1c9e60b012379f8869c11818d1797f45b21dbb2f2564ba61ae1',
      },
      {
        url: `${RIEDL}/ffprobe.zip`,
        sha256: '6ef2df5f575042923a28537ab37adf936f28bf3e7b85de23a1447ed447ec1dbd',
      },
    ],
    layout: 'flat',
    binaries: ['ffmpeg', 'ffprobe'],
  },
};

/** The encoders the export needs: H.264, H.265 and AV1. */
export const REQUIRED_ENCODERS = ['libx264', 'libx265', 'libsvtav1'];
