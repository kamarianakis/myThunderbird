#!/bin/bash
# Removes the helper. Afterwards mid: links open nowhere again (as before installing it).
set -euo pipefail

DEST="$HOME/Applications/Betterbird Link Helper.app"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

"$LSREGISTER" -u "$DEST" 2>/dev/null || true
rm -rf "$DEST"
defaults delete local.manos.betterbird-link-helper 2>/dev/null || true
echo "Removed $DEST. The log, if you want it gone too: ~/Library/Logs/Betterbird Link Helper.log"
