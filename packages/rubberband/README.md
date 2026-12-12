# @lyra/rubberband

[Rubber Band Library](https://breakfastquay.com/rubberband/) 4.0.0 by Particular Programs Ltd., built to
WebAssembly, and a small loader for its C API. Lyra Studio's player worklet uses it to slow playback down
without changing the pitch.

- `rubberband.wasm` is upstream's single-file build (`single/RubberBandSingle.cpp`: built-in FFT and
  resampler, no threads) with the C API calls of `rubberband/rubberband-c.h` that the worklet uses. It is
  committed, with its sha256 in `rubberband.wasm.sha256`.
- `src/index.ts` instantiates it without Emscripten's JavaScript glue, so it also runs inside an
  `AudioWorkletGlobalScope`, and gives typed access to the C API and the module's memory.

## Building

```bash
pnpm --filter @lyra/rubberband build:wasm   # rebuild rubberband.wasm (and COPYING)
pnpm --filter @lyra/rubberband check:wasm   # rebuild in a temporary folder and compare the sha256
```

`build/build.sh` downloads the upstream release (checked by sha256) and compiles it in a pinned
`emscripten/emsdk` Docker image, so the build is reproducible byte for byte. It needs Docker and network
access.

## License

Rubber Band is free software under the GNU General Public License, version 2 or (at your option) any later
version; see `COPYING`, copied from the upstream release. This package, including the loader, is
distributed under the same terms (GPL-2.0-or-later), which lets Lyra Studio ship it under GPL-3.0-or-later.
Nothing in it comes from the `rubberband-wasm` npm package, whose wrapper code is GPLv2 only.
