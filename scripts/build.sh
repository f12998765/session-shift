#!/usr/bin/env bash
# 无构建步骤：src/ 就是可直接加载的扩展目录，这里只做一次干净拷贝到 dist/
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SRC="$ROOT/src"
DIST="$ROOT/dist"

rm -rf "$DIST"
mkdir -p "$DIST"
cp -R "$SRC"/. "$DIST"/

echo "Built: $DIST"
