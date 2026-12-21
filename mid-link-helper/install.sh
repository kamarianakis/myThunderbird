#!/bin/bash
# Builds the helper, installs it in ~/Applications and makes it the app that opens mid: links.
set -euo pipefail
cd "$(dirname "$0")"

NAME="Betterbird Link Helper.app"
DEST="$HOME/Applications/$NAME"
LSREGISTER=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister

./build.sh
mkdir -p "$HOME/Applications"
rm -rf "$DEST"
cp -R "build/$NAME" "$DEST"

# Forget the copy in build/ so macOS only knows the installed one, then register that one.
"$LSREGISTER" -u "build/$NAME" 2>/dev/null || true
rm -rf build
"$LSREGISTER" -f "$DEST"
"$DEST/Contents/MacOS/BetterbirdLinkHelper" --register
echo
"$DEST/Contents/MacOS/BetterbirdLinkHelper" --status
