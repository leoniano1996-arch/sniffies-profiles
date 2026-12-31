#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
OUT="patches/0001-pins-endpoint.patch"
mkdir -p patches
git add -N main.ts deno.json
{ echo "# Rutas /api/pins + exclude de deno.json. Aplicar con: git apply --recount"; git diff --no-color -- main.ts deno.json; } > "$OUT"
echo "Escrito $OUT ($(wc -l < "$OUT") líneas)"
