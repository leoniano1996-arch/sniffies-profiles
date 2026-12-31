#!/usr/bin/env bash
# Comprueba entorno y coherencia ANTES de compilar. Falla rápido y claro.
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
fail=0
say() { printf '%s\n' "$*"; }
bad() { printf 'FALLO  %s\n' "$*"; fail=1; }
ok()  { printf 'ok     %s\n' "$*"; }

say "== preflight =="

# Java
if command -v java >/dev/null 2>&1; then
  JV="$(java -version 2>&1 | head -n1)"
  case "$JV" in
    *\"17*|*\"21*) ok "java: $JV" ;;
    *) bad "se requiere JDK 17 (encontrado: $JV)" ;;
  esac
else
  bad "no hay java en PATH"
fi

# SDK
if [ -n "${ANDROID_HOME:-}" ] && [ -d "${ANDROID_HOME:-/nonexistent}" ]; then
  ok "ANDROID_HOME definido"
elif [ -f android/local.properties ]; then
  ok "android/local.properties presente"
else
  bad "falta ANDROID_HOME o android/local.properties"
fi

# Gradle o wrapper
if [ -f android/gradlew ]; then
  ok "wrapper presente"
elif command -v gradle >/dev/null 2>&1; then
  ok "gradle en PATH ($(gradle --version 2>/dev/null | awk '/^Gradle/{print $2; exit}'))"
else
  bad "ni wrapper ni gradle en PATH"
fi

# Assets y script
if [ -s android/app/src/main/assets/userscript.js ]; then
  ok "userscript presente ($(wc -c < android/app/src/main/assets/userscript.js) bytes)"
else
  bad "falta o está vacío android/app/src/main/assets/userscript.js"
fi

# Marcadores de trabajo sin terminar
if grep -rn --include=*.kt --include=*.js -e 'TODO' -e 'implementar aquí' android/app/src/main | grep -q .; then
  bad "hay TODO o 'implementar aquí' en el código"
else
  ok "sin TODOs"
fi

# Coherencia de versión entre script y app
SV="$(sed -n "s/.*var VERSION = '\([0-9.]*\)'.*/\1/p" android/app/src/main/assets/userscript.js | head -n1)"
AV="$(sed -n 's/.*versionName = "\([0-9.]*\)".*/\1/p' android/app/build.gradle.kts | head -n1)"
if [ -n "$SV" ] && [ "$SV" = "$AV" ]; then
  ok "versión coherente ($SV)"
else
  bad "versión del script ($SV) distinta de versionName ($AV)"
fi

# deno, solo si existe
if command -v deno >/dev/null 2>&1; then ok "deno disponible"; else say "aviso  deno no instalado (se saltan tareas deno)"; fi

say "== fin =="
exit "$fail"
