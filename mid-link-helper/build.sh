#!/bin/bash
# Builds "build/Betterbird Link Helper.app". Needs the Xcode Command Line Tools (swiftc).
set -euo pipefail
cd "$(dirname "$0")"

APP="build/Betterbird Link Helper.app"
rm -rf build
mkdir -p "$APP/Contents/MacOS"
cp Info.plist "$APP/Contents/Info.plist"
swiftc -O -swift-version 5 -target "$(uname -m)-apple-macos13.0" \
  -o "$APP/Contents/MacOS/BetterbirdLinkHelper" src/main.swift
# Ad-hoc signature: enough for an app built and run on this Mac.
codesign --force --sign - "$APP"
echo "Built $APP"
