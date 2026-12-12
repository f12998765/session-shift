#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist"
RELEASES="$ROOT/releases"

bash "$ROOT/scripts/build.sh"
mkdir -p "$RELEASES"

VERSION="$(node -p "const m=require('$DIST/manifest.json'); (m.version_name || m.version).replace(/[^0-9A-Za-z._-]/g,'')")"
ZIP="$RELEASES/session_shift_v${VERSION}.zip"

rm -f "$ZIP"
(cd "$DIST" && zip -qr "$ZIP" .)

echo "Packaged: $ZIP"
