# 04 — Compilar, firmar y publicar Sniffies Profiles

## Nombre
Compilación y firma del APK de Android, generación del script de iPhone y publicación.

## Propósito
Entregar una versión nueva y verificada de Sniffies Profiles para Android e iPhone, que se instale sobre la versión anterior sin perder datos, y publicar su código fuente.

## Frecuencia / activador
- Cuando [01](01-revision-diaria-opengriffies.md), [02](02-vigilar-rutas-api-sniffies.md) o [03](03-modo-seguro-y-respaldo-api.md) generan un cambio que debe publicarse.
- Cuando el propietario pide una versión nueva.
- No hay una frecuencia propia. Si solo cambió la documentación, sube únicamente esos documentos.

## Requisitos previos
- **Repositorio:** https://github.com/leoniano1996-arch/sniffies-profiles, rama `main`. Cuenta de publicación: `leoniano1996-arch`, con el conector de GitHub autorizado (en el asistente original, `user-GitHub-xai`).
- **Herramientas:** JDK 17 o 21, Gradle **8.9**, Android SDK con plataforma **35** y Android SDK Build-Tools (`zipalign`, `apksigner`, `aapt`), Node.js, Python 3, Chrome o Chromium para las pruebas y Git opcional. Deno es opcional.
- **Identidad de la app:** paquete `com.sniffies.profiles`, Android mínimo 8.0 (API 26), objetivo API 35.
- **Firma:** la clave y sus contraseñas existen **solo en la máquina del mantenedor**, en `/workspace/sniffies-work/keystore/`:
  - almacén de claves: `sniffies-release.jks`, alias `sniffies`;
  - contraseñas: `keystore-credentials.txt`, en la misma carpeta.
  - Si trabajas en otra máquina, pide al propietario que firme él o que te transfiera la clave por un medio privado y seguro. **Nunca** subas estos archivos al repositorio ni copies sus contraseñas en documentos, comandos guardados o informes.
  - SHA-256 del certificado, que **debe coincidir** para que las actualizaciones se instalen sobre las versiones anteriores:
    `f5f470a4c1e4e96858f4d8378d30ef635018100a6c66731105a3c400532d246f`
- **Rutas en la máquina del mantenedor:**
  - Copia limpia para publicar: `/workspace/sniffies-publish/sniffies-profiles`.
  - Copia de trabajo anterior: `/workspace/sniffies-work/sniffies-profiles`. Puede contener material que no debe publicarse.
  - JDK: `/workspace/forga-work/tools/jdk`. Gradle: `/workspace/sniffies-work/gradle-8.9/bin/gradle`. SDK: `/workspace/sniffies-work/sdk` (Build-Tools `34.0.0`).
  - Salida de APK firmados: `/workspace/apk-output/`. Scripts de iPhone: `/workspace/apk-output/ios/`.
- En otra máquina, clona el repositorio y adapta las rutas del entorno.

## Pasos

### 1. Preparar el entorno y la copia de trabajo
1. Asegúrate de que nadie más esté compilando o editando la misma carpeta.
2. Compara tu copia con la rama `main` de GitHub. Si empiezas desde cero: `git clone https://github.com/leoniano1996-arch/sniffies-profiles.git`. La copia limpia de la máquina del mantenedor no tiene historial sincronizado con GitHub: no uses su estado local de Git como prueba de lo que está publicado.
3. Guarda una copia de los archivos que vas a cambiar para poder revertirlos.
4. Configura el entorno desde la raíz del proyecto:
```bash
export SNF_ROOT="$PWD"
# Valores de la máquina del mantenedor; cámbialos en otra máquina.
export JAVA_HOME=/workspace/forga-work/tools/jdk
export ANDROID_HOME=/workspace/sniffies-work/sdk
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:/workspace/sniffies-work/gradle-8.9/bin:$ANDROID_HOME/build-tools/34.0.0:$PATH"
java -version
gradle --version
```
No uses la configuración de compilación de OpenGriffies ni su clave de depuración para firmar Sniffies Profiles.

### 2. Subir la versión
1. Abre `android/app/build.gradle.kts`.
2. Aumenta `versionCode` en **1**. Debe ser mayor que el de cualquier versión ya entregada. Cambia `versionName` a la nueva versión legible.
   - Referencia: 1.3.9 = `versionCode` 10; 1.4.0 = `versionCode` 11. La siguiente versión podría ser 1.4.1 con `versionCode` 12.
3. Actualiza la misma versión en:
   - `android/app/src/main/assets/scripts/manifest.json` → `"version"`;
   - `android/app/src/main/assets/scripts/00-core.js` → `var VERSION = '…'`;
   - el generador de iPhone en `scripts/build-ios-….mjs` → `const VERSION = '…'`;
   - `@version` de cada script que hayas modificado;
   - `README.md` (español e inglés) y `ios/README.md`.
4. Busca restos de la versión anterior:
```bash
grep -rnF '1.4.0' android/app/src/main/java android/app/src/main/assets/scripts/manifest.json android/app/src/main/assets/scripts/00-core.js android/app/build.gradle.kts
```
   Cambia los textos que indican la versión actual, como el de `DiagActivity.kt`. No cambies los nombres de migraciones históricas.
5. Prepara la migración de `ScriptStore.kt` si corresponde, como indica [03](03-modo-seguro-y-respaldo-api.md).

### 3. Regenerar los scripts y el paquete de iPhone
Los módulos de `android/app/src/main/assets/scripts/` son la fuente. No edites a mano los archivos combinados.

1. Elige el generador específico de iPhone más reciente en `scripts/` y revisa al principio de qué carpeta lee.
   - `scripts/build-ios-140.mjs`: generador de 1.4.0; acepta `SNF_ROOT`. En GitHub, comprueba qué generadores están publicados antes de elegir.
   - `scripts/build-ios-138.mjs` es antiguo y lee de una ruta fija de la copia anterior. **No lo uses** para versiones nuevas.
   - `scripts/build-ios-userscript.mjs` genera un paquete genérico **sin** las adaptaciones de iPhone (Tweaks, Detector de medios, enlaces de actualización). El README todavía lo menciona; no sobrescribas con él el script final de iPhone.
2. Copia el generador más reciente si la versión cambió y actualiza su `VERSION`. Ejemplo para pasar de 1.4.0 a 1.4.1:
```bash
cd "$SNF_ROOT"
cp scripts/build-ios-140.mjs scripts/build-ios-141.mjs
sed -i "s/const VERSION = '1.4.0';/const VERSION = '1.4.1';/" scripts/build-ios-141.mjs
export IOS_BUILD=scripts/build-ios-141.mjs   # si recompilas la misma versión, usa su generador actual
```
3. Genera el script de iPhone:
```bash
mkdir -p /workspace/apk-output/ios   # en otra máquina usa otra carpeta y ajusta las rutas siguientes
export VERSION_APP=$(sed -n 's/.*versionName = "\(.*\)".*/\1/p' android/app/build.gradle.kts)
SNF_ROOT="$SNF_ROOT" node "$IOS_BUILD" ios/Sniffies.user.js "/workspace/apk-output/ios/Sniffies-$VERSION_APP.user.js"
cp ios/Sniffies.user.js /workspace/apk-output/ios/Sniffies.user.js
node --check ios/Sniffies.user.js
sed -n '1,20p' ios/Sniffies.user.js
```
4. Comprueba en la cabecera que `@version` es la nueva y que `@updateURL` y `@downloadURL` apuntan a:
   https://raw.githubusercontent.com/leoniano1996-arch/sniffies-profiles/main/ios/Sniffies.user.js
5. Regenera también el paquete incluido en Android, que Android usa como referencia heredada (`ScriptStore` lee principalmente los scripts individuales):
```bash
node scripts/build-ios-userscript.mjs android/app/src/main/assets/userscript.js
node --check android/app/src/main/assets/userscript.js
```
   Indica siempre el archivo de destino: sin argumento, este comando sobrescribe `ios/Sniffies.user.js`.

### 4. Ejecutar las pruebas
1. Comprueba la sintaxis de todos los scripts:
```bash
cd "$SNF_ROOT"
for f in android/app/src/main/assets/scripts/*.js android/app/src/main/assets/scripts/imported/*.user.js; do
  node --check "$f" || { echo "Error en $f"; exit 1; }
done
mkdir -p /tmp/bundlecheck
python3 scripts/check-bundle.py
for f in /tmp/bundlecheck/parts/*.js; do node --check "$f" || break; done
bash scripts/preflight.sh
```
   `check-bundle.py` reproduce el envoltorio que Android aplica a cada script. `preflight.sh` revisa el entorno y que la versión del paquete coincida con la de la app.
2. Ejecuta las pruebas de navegador con páginas simuladas. Están fuera del repositorio, en la máquina del mantenedor, y no deben publicarse.
   - Pruebas generales de español e inglés (versión 1.3.9), que leen de una carpeta fija; revisa `SCRIPTS_DIR` al inicio y ajústalo en una copia si hace falta:
```bash
SNF_LANG=es-ES node /workspace/i18n/harness/android3p.mjs
SNF_LANG=en-US node /workspace/i18n/harness/android3p.mjs
SNF_LANG=es-ES node /workspace/i18n/harness/ios3p.mjs "$SNF_ROOT/ios/Sniffies.user.js"
SNF_LANG=en-US node /workspace/i18n/harness/ios3p.mjs "$SNF_ROOT/ios/Sniffies.user.js"
```
   - Pruebas posteriores de cuentas (creadas durante el desarrollo de 1.4.0):
```bash
SNF_SCRIPTS_DIR="$SNF_ROOT/android/app/src/main/assets/scripts" SNF_LANG=es-ES node /workspace/accounts-1310/test-android.mjs
SNF_SCRIPTS_DIR="$SNF_ROOT/android/app/src/main/assets/scripts" SNF_LANG=en-US node /workspace/accounts-1310/test-android.mjs
SNF_SCRIPTS_DIR="$SNF_ROOT/android/app/src/main/assets/scripts" SNF_LANG=es-ES node /workspace/accounts-1310/test-ios.mjs "$SNF_ROOT/ios/Sniffies.user.js"
SNF_SCRIPTS_DIR="$SNF_ROOT/android/app/src/main/assets/scripts" SNF_LANG=en-US node /workspace/accounts-1310/test-ios.mjs "$SNF_ROOT/ios/Sniffies.user.js"
```
   - Existe una prueba más antigua en `/workspace/sniffies-work/harness/test138.mjs`; úsala solo si las anteriores no están disponibles.
   - Si hay pruebas más recientes, usa esas. Ejecuta las pruebas de una en una, porque guardan capturas en `/workspace/apk-output/screens/`.
   - En otra máquina sin estas pruebas, crea una página local equivalente que cargue los scripts y simule las respuestas de la API.
3. Revisa las capturas: el logotipo abre el panel, no hay botones flotantes, los controles no se superponen y no hay errores en `window.__snfScriptErrors`.
4. Si cambió la API, ejecuta también las verificaciones de [03](03-modo-seguro-y-respaldo-api.md).

No continues si una prueba falla. Si crees que la prueba está desactualizada, demuestra la causa y actualízala; no ignores el fallo.

### 5. Compilar Android
```bash
cd "$SNF_ROOT/android"
gradle :app:assembleRelease
```
El repositorio no incluye `gradlew`. Si en tu copia existe, puedes usar `./gradlew`. `make build` y `bash scripts/verify.sh` llaman directamente a `./gradlew`, por lo que fallan si no se generó el wrapper.
El resultado sin firmar es `android/app/build/outputs/apk/release/app-release-unsigned.apk`.

### 6. Alinear y firmar
```bash
cd "$SNF_ROOT"
mkdir -p /workspace/apk-output
KS=/workspace/sniffies-work/keystore/sniffies-release.jks
UNSIGNED=android/app/build/outputs/apk/release/app-release-unsigned.apk
ALIGNED=$(mktemp --suffix=.apk)
OUT="/workspace/apk-output/SniffiesProfiles-$VERSION_APP-signed.apk"

zipalign -f -p 4 "$UNSIGNED" "$ALIGNED"
apksigner sign --ks "$KS" --ks-key-alias sniffies --out "$OUT" "$ALIGNED"
rm -f "$ALIGNED"
```
`apksigner` pedirá la contraseña de forma interactiva, y el propietario o la persona autorizada puede introducirla sin dejarla escrita en el comando. En una ejecución automática, lee las contraseñas del archivo privado dentro del proceso y pásalas a `apksigner` mediante variables de entorno (`--ks-pass env:NOMBRE` y `--key-pass env:NOMBRE`), sin imprimirlas. No pongas contraseñas directamente en la línea de comandos. Si ya existe un APK entregado con esa misma versión y no es el mismo archivo, no lo sobrescribas: revisa si debes subir la versión.

### 7. Verificar el APK firmado
```bash
apksigner verify --verbose --print-certs "$OUT"
CERT=$(apksigner verify --print-certs "$OUT" | sed -n 's/^Signer #1 certificate SHA-256 digest: //p' | tr -d ':' | tr 'A-F' 'a-f')
EXPECTED=f5f470a4c1e4e96858f4d8378d30ef635018100a6c66731105a3c400532d246f
[ "$CERT" = "$EXPECTED" ] && echo "Firma correcta" || echo "ERROR: la firma no coincide; no entregar"
aapt dump badging "$OUT" | sed -n '1p'
sha256sum "$OUT"
```
- El certificado debe coincidir exactamente, sin contar dos puntos ni mayúsculas.
- `aapt` debe mostrar `name='com.sniffies.profiles'` y los `versionCode` y `versionName` nuevos.
- Comprueba que el APK contiene los scripts nuevos comparando un archivo extraído. Por ejemplo: `unzip -p "$OUT" assets/scripts/05-api.js | cmp - android/app/src/main/assets/scripts/05-api.js && echo igual`.
- Si todo es correcto, copia el archivo firmado al nombre de entrega habitual, `/workspace/apk-output/SniffiesProfiles-<versión>.apk`, y elimina el nombre temporal.
- Si tienes un teléfono o emulador, instala encima con `adb install -r "$APK"`. No desinstales la versión anterior.

### 8. Revisar y publicar en GitHub
1. Haz una lista exacta de los archivos modificados o nuevos. Incluye los scripts, sus manifiestos, los paquetes regenerados, el generador de iPhone, la versión y la documentación correspondiente.
2. Revisa cada archivo y compara con lo que hay ahora en `main`. Si otra persona publicó cambios mientras trabajabas, combínalos y repite las pruebas.
3. Comprueba que no hay claves privadas, contraseñas, cookies ni datos personales. Respeta `.gitignore`.
4. Si usas el conector `user-GitHub-xai`, sube todos los archivos juntos con **Push Files** (`push_files`): propietario `leoniano1996-arch`, repositorio `sniffies-profiles`, rama `main`, un mensaje como `Release 1.4.1` y la lista de pares ruta/contenido. Para un solo archivo puedes usar **Create Or Update File**. Es la forma prevista para la copia limpia de la máquina del mantenedor.
5. Si tienes un clon normal de Git, puedes usar `git add` con las rutas concretas, revisar `git diff --cached`, crear el commit y hacer `git push origin main`. No uses `git add .` sin revisar.
6. Abre el commit en GitHub y comprueba que contiene todos los archivos. Consulta la pestaña **Actions** (flujo `.github/workflows/build.yml`).
7. Comprueba la versión publicada de iPhone:
```bash
curl -fsSL https://raw.githubusercontent.com/leoniano1996-arch/sniffies-profiles/main/ios/Sniffies.user.js | sed -n '1,8p'
```
8. Entrega el APK firmado al propietario por privado. No crees una descarga pública del APK sin su decisión: algunas compilaciones locales incluyeron Full Suite, que no tiene licencia.

## Exclusiones y reglas de seguridad
- **Nunca** subas la clave de firma, contraseñas, `keystore/`, `local.properties`, cookies, tokens, archivos APK, resultados de compilación, código descargado de Sniffies (`selectors/`), pruebas con datos (`harness/`, `fixtures/`, `.har`) ni `full-suite.user.js`.
- Conserva `LICENSE` (GPL-3.0) y `THIRD_PARTY_NOTICES.md` (avisos MIT de los scripts importados).
- No hagas `push` forzado, no reescribas el historial y no cambies la visibilidad del repositorio.
- No firmes una actualización con una clave distinta. No elimines funciones existentes.
- **Riesgo por los términos de servicio:** los [términos de Sniffies](https://sniffies.com/policies/terms-of-service) prohíben el uso de herramientas y API no autorizadas, así como la automatización y la recopilación de datos. Usar esta app, sobre todo sus funciones basadas en la API, puede provocar la **suspensión o eliminación de la cuenta**. Mantén este aviso y no amplíes el uso de la API sin necesidad.

## Criterio de éxito
- Las pruebas de sintaxis y de navegador pasan en Android e iPhone.
- El APK está firmado con el certificado correcto, tiene un `versionCode` mayor y se puede instalar encima de la versión anterior.
- El script de iPhone tiene la misma versión y se descarga desde la URL pública.
- El código correspondiente está publicado en `main` sin secretos ni archivos excluidos.

## Qué informar y cuándo guardar silencio
- Informa al propietario en español: versión y `versionCode`, cambios, pruebas realizadas, si se probó o no en un teléfono real, ubicación del APK, su SHA-256, confirmación de la firma, enlace del commit y enlace del script de iPhone.
- Informa también si la publicación falló o quedó incompleta.
- **Guarda silencio** si no hubo cambios y no se compiló nada. Si la compilación forma parte de la revisión diaria, incluye el resultado en un único informe.

## Recuperación ante fallos comunes
| Problema | Qué hacer |
| --- | --- |
| `SDK location not found` | Define `ANDROID_HOME` o crea `android/local.properties` con `sdk.dir=/ruta/al/sdk`. No subas ese archivo. |
| Versión de Java incorrecta | Usa JDK 17 o 21 y revisa `JAVA_HOME`. |
| `./gradlew: No such file or directory` | Usa `gradle :app:assembleRelease`, o genera el wrapper en local con `cd android && gradle wrapper --gradle-version 8.9`. |
| `preflight.sh` indica versiones distintas | Corrige `00-core.js` o `build.gradle.kts` y vuelve a generar `userscript.js`. |
| `preflight.sh` detecta TODO | Termina el trabajo pendiente o revisa si la palabra aparece por casualidad; no ocultes trabajo incompleto. |
| `locations patch mismatch` | Adapta `patchLocations` del generador de iPhone al nuevo `98-locations.js`. |
| El script de iPhone no contiene un cambio | Revisa la carpeta `root` y la variable `SNF_ROOT` del generador. Probablemente usaste un generador antiguo. |
| La firma no coincide o Android muestra conflicto de paquetes | No entregues el APK. Verifica que usaste `sniffies-release.jks` y el alias `sniffies`. No pidas al usuario que desinstale la app sin advertirle que perderá sus datos. |
| Se perdió la clave | Busca la copia de seguridad privada del propietario. Una clave nueva impide actualizar la app instalada; solo el propietario puede decidir ese cambio. |
| Falla la subida a GitHub | Comprueba qué archivos llegaron a `main` y sube solo los que falten o difieran, después de volver a revisar la rama. |
| La URL raw muestra la versión anterior | Espera unos minutos por la caché y vuelve a consultar. También puedes consultar el archivo en el commit concreto. |
| Se publicó un secreto por error | Avisa de inmediato al propietario. Considera el secreto expuesto; borrar el archivo no lo elimina del historial. No intentes reescribir el historial sin su autorización. |
| Una versión publicada tiene un fallo grave | Prepara una reversión del código y publícala con un `versionCode` **mayor**. Android no permite instalar normalmente una versión con un código menor. |


---

## Publicar solo cambios de scripts por OTA (sin compilar nuevo APK)

A partir de **1.4.7** (versionCode 18), la app de Android descarga y aplica automáticamente actualizaciones firmadas de los scripts incluidos desde `ota/manifest.json` (al iniciar, cada 6 horas, o con el botón **Buscar actualizaciones de scripts** en el panel). Así, un arreglo en `android/app/src/main/assets/scripts/*.js` no requiere compilar ni reinstalar el APK.

1. Edita los scripts necesarios en `android/app/src/main/assets/scripts/` y verifica su sintaxis con `node --check`.
2. Regenera y firma la carpeta `ota/` (usa la clave privada ECDSA P-256 local en `/workspace/sniffies-work/keystore/ota-signing-key`, que **nunca** se sube al repositorio):
```bash
cd "$SNF_ROOT"
node scripts/publish-ota.mjs
# o con versión explícita:
node scripts/publish-ota.mjs --version 1.4.7.2
```
   El script copia los scripts incluidos en `ota/scripts/`, calcula el SHA-256 de cada uno, genera `ota/manifest.json`, lo firma en `ota/manifest.sig` y verifica automáticamente firma y hashes con la clave pública embebida en el APK.
3. Si el cambio también aplica a iPhone, regenera `ios/Sniffies.user.js` con `node scripts/build-ios-147.mjs ios/Sniffies.user.js` (la extensión Userscripts se actualiza sola desde `@updateURL`).
4. Sube a `main` en GitHub los archivos modificados en `android/app/src/main/assets/scripts/`, `ota/manifest.json`, `ota/manifest.sig`, `ota/scripts/*.js` y (si aplica) `ios/Sniffies.user.js`. Nunca subas `ota-signing-key` ni `android/local-secrets/`.
