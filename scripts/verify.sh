#!/usr/bin/env bash
# Puertas completas. Falla en la primera que se rompa.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

bash scripts/preflight.sh

if command -v deno >/dev/null 2>&1; then
  deno task lint
  deno task check:userscript
fi

if command -v node >/dev/null 2>&1; then
  node --check android/app/src/main/assets/userscript.js
fi

cd android
./gradlew :app:compileDebugKotlin --stacktrace
./gradlew :app:assembleDebug --stacktrace
./gradlew :app:assembleRelease --stacktrace
echo "VERDE"
