#!/usr/bin/env bash
# Rama, parche, wrapper y build debug. Aborta si preflight falla.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

git rev-parse --is-inside-work-tree >/dev/null 2>&1 || {
  echo "Ejecuta esto dentro del clon de ChassWoods/sniffies-app"; exit 1;
}

bash scripts/preflight.sh || { echo "Preflight en rojo: corrige y repite."; exit 1; }

BRANCH="feat/inject-premium"
if git show-ref --verify --quiet "refs/heads/$BRANCH"; then
  git switch "$BRANCH"
else
  git switch -c "$BRANCH"
fi

if git apply --recount --check patches/0001-pins-endpoint.patch 2>/dev/null; then
  git apply --recount patches/0001-pins-endpoint.patch
  echo "Parche aplicado"
else
  echo "Parche ya aplicado o sin aplicar limpio: sigo"
fi

cd android

if [ ! -f gradlew ]; then
  command -v gradle >/dev/null 2>&1 || {
    echo "Sin wrapper y sin gradle. Abre android/ en Android Studio y repite."; exit 2;
  }
  gradle wrapper --gradle-version 8.9
fi

if [ ! -f local.properties ] && [ -n "${ANDROID_HOME:-}" ]; then
  echo "sdk.dir=$ANDROID_HOME" > local.properties
fi

./gradlew :app:compileDebugKotlin --stacktrace
./gradlew :app:assembleDebug --stacktrace
