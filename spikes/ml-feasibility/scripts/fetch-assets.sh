#!/usr/bin/env bash
# Downloads the M0 models and songs into assets/ and verifies them against assets.lock.
# Lock format, one entry per line: <sha256 or -> <path under assets/> <url>
# A "-" hash is only accepted with --update-lock, which records the hash of the downloaded file.
set -euo pipefail
cd "$(dirname "$0")/.."

update=false
[[ "${1:-}" == --update-lock ]] && update=true

out=$(mktemp)
trap 'rm -f "$out"' EXIT

while IFS= read -r line; do
  if [[ -z "$line" || "$line" == \#* ]]; then
    echo "$line" >>"$out"
    continue
  fi
  read -r sha path url <<<"$line"
  dest="assets/$path"
  if [[ ! -f "$dest" ]]; then
    mkdir -p "$(dirname "$dest")"
    echo "fetch $path"
    curl -fL --retry 3 --progress-bar -o "$dest.part" "$url"
    mv "$dest.part" "$dest"
  fi
  actual=$(sha256sum "$dest" | cut -d' ' -f1)
  if [[ "$sha" == "-" ]]; then
    $update || { echo "no hash recorded for $path; rerun with --update-lock" >&2; exit 1; }
    sha=$actual
  elif [[ "$sha" != "$actual" ]]; then
    echo "checksum mismatch for $path" >&2
    exit 1
  fi
  echo "$sha $path $url" >>"$out"
done <assets.lock

$update && cp "$out" assets.lock
echo "assets ok"
