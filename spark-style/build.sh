#!/bin/bash
# Build every extension in extensions/ into dist/<name>@local.xpi (an xpi is just a zip).
set -e
cd "$(dirname "$0")"
mkdir -p dist
for d in extensions/*/; do
  name=$(basename "$d")
  id=$(python3 -c "import json,sys;print(json.load(open('$d/manifest.json'))['browser_specific_settings']['gecko']['id'])")
  rm -f "dist/$id.xpi"
  (cd "$d" && zip -qr "../../dist/$id.xpi" . -x '.DS_Store')
  echo "built dist/$id.xpi"
done
