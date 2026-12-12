#!/usr/bin/env bash
# Builds rubberband.wasm from upstream Rubber Band in a pinned Emscripten image, so the committed file can be
# reproduced byte for byte. Needs Docker and network access.
# Usage: bash packages/rubberband/build/build.sh [--check]
#   --check  build into a temporary folder and compare with the committed rubberband.wasm.sha256
set -euo pipefail

RUBBERBAND_VERSION=4.0.0
RUBBERBAND_SHA256=af050313ee63bc18b35b2e064e5dce05b276aaf6d1aa2b8a82ced1fe2f8028e9
EMSDK_IMAGE=emscripten/emsdk:6.0.13@sha256:fb7864e398acfda863dfcea78b8bc8adad359fa60c6a0bbeb845931de64aa68a

# The C API the stretch worklet uses (rubberband/rubberband-c.h), plus the allocator for its buffers.
EXPORTS=(
  malloc
  free
  rubberband_new
  rubberband_delete
  rubberband_reset
  rubberband_set_time_ratio
  rubberband_get_preferred_start_pad
  rubberband_get_start_delay
  rubberband_set_max_process_size
  rubberband_get_samples_required
  rubberband_process
  rubberband_available
  rubberband_retrieve
)

package=$(cd "$(dirname "$0")/.." && pwd)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

curl -fsSL "https://breakfastquay.com/files/releases/rubberband-$RUBBERBAND_VERSION.tar.bz2" -o "$work/rubberband.tar.bz2"
echo "$RUBBERBAND_SHA256  $work/rubberband.tar.bz2" | sha256sum -c --quiet
tar -xjf "$work/rubberband.tar.bz2" -C "$work"

exported=$(printf '_%s,' "${EXPORTS[@]}")

# RubberBandSingle.cpp is upstream's single-file build: built-in FFT and resampler, no threads, the C API
# included. STANDALONE_WASM leaves out Emscripten's JavaScript glue; src/index.ts provides the few imports.
docker run --rm \
  -v "$work:/work" \
  -w "/work/rubberband-$RUBBERBAND_VERSION" \
  -u "$(id -u):$(id -g)" \
  -e EM_CACHE=/work/emcache \
  "$EMSDK_IMAGE" \
  em++ single/RubberBandSingle.cpp \
  -O3 \
  -sSTANDALONE_WASM=1 \
  --no-entry \
  -sALLOW_MEMORY_GROWTH=1 \
  -sFILESYSTEM=0 \
  -sEXPORTED_FUNCTIONS="${exported%,}" \
  -o /work/rubberband.wasm

if [[ "${1:-}" == "--check" ]]; then
  (cd "$work" && sha256sum -c "$package/rubberband.wasm.sha256")
  exit 0
fi

cp "$work/rubberband.wasm" "$package/rubberband.wasm"
cp "$work/rubberband-$RUBBERBAND_VERSION/COPYING" "$package/COPYING"
(cd "$package" && sha256sum rubberband.wasm > rubberband.wasm.sha256)
echo "built $package/rubberband.wasm (Rubber Band $RUBBERBAND_VERSION)"
