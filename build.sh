#!/bin/sh
# Builds the MIDIMaster desktop app (Electron) for this system into dist/<version>/:
#   macOS: a universal .dmg and .zip (Intel and Apple silicon); a Mac is needed for these.
#   Linux: an AppImage and a .deb.
# Usage: sh build.sh [targets] [options], e.g. "sh build.sh AppImage" builds the AppImage only,
# "sh build.sh --dir" only the unpacked app.
# Needs Node.js 20 or later (npm comes with it). Windows: build.bat.
set -eu
cd "$(dirname "$0")"

case "$(uname -s)" in
  Darwin) target=--mac; system=macOS ;;
  Linux) target=--linux; system=Linux ;;
  *) echo "Unsupported system ($(uname -s)). On Windows run build.bat." >&2; exit 1 ;;
esac

if ! command -v npm >/dev/null 2>&1; then
  echo "Node.js not found. Install Node.js 20 or later from https://nodejs.org/ and run this again." >&2
  exit 1
fi
if ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)'; then
  echo "Node.js 20 or later is needed (found $(node --version))." >&2
  exit 1
fi
# VS Code terminals set this, and Electron then runs as plain Node.
unset ELECTRON_RUN_AS_NODE || true

if [ ! -d node_modules/electron-builder ] || [ ! -d node_modules/@julusian/midi ]; then
  echo "Installing the build tools and the MIDI module..."
  npm ci || npm install
fi

version=$(node -p "require('./package.json').version")
out="dist/$version"
echo "Building MIDIMaster $version for $system into $out/ ..."
if ! npx electron-builder "$target" "$@" --publish never "-c.directories.output=$out"; then
  echo "Build failed." >&2
  exit 1
fi
echo "Done: the packages are in $(pwd)/$out"
