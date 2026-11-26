#!/bin/sh
# Builds quick-move.xpi next to this script.
set -e
cd "$(dirname "$0")"
rm -f quick-move.xpi
zip -r -X quick-move.xpi manifest.json background.js experiment picker options history images -x '*.DS_Store'
echo "Built $(pwd)/quick-move.xpi"
