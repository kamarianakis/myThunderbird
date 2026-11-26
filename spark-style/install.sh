#!/bin/bash
# Install the Spark look into a Thunderbird profile.
# usage: ./install.sh "/Users/you/Library/Thunderbird/Profiles/xxxx.default-release"
# (find yours in Thunderbird: Help > Troubleshooting Information > Profile Folder)
# Quit Thunderbird first. Existing chrome/ files are backed up with a .bak suffix.
set -e
cd "$(dirname "$0")"
P="$1"
[ -d "$P" ] || { echo "usage: $0 <profile folder>"; exit 1; }
./build.sh
mkdir -p "$P/chrome" "$P/extensions"
for f in chrome/*.css; do
  [ -f "$P/$f" ] && cp "$P/$f" "$P/$f.bak"
  cp "$f" "$P/$f"
done
cp dist/*.xpi "$P/extensions/"
if [ -f "$P/user.js" ]; then
  echo "user.js exists: not touched. Merge the lines from user.js here by hand if you want them."
else
  cp user.js "$P/user.js"
fi
echo "Done. Start Thunderbird, then enable the extensions in Tools > Add-ons and Themes if asked."
