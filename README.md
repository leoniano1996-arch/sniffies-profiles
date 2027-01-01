# Sniffies Profiles

[Español](#español) · [English](#english)

## Español

Cliente no oficial para Android que carga Sniffies en un WebView e inyecta userscripts modulares. Versión **1.4.7** (versionCode 18). El panel principal se abre tocando el **logotipo de Sniffies** (insignia ★). Los controles están en ese panel o en la barra inferior; no hay botones flotantes sobre el contenido.

**Idioma:** la interfaz que añade la app (panel del logo, Cercanos, Bandeja rápida, Favoritos, Ubicaciones, filtros, fotos, Tweaks y el editor de scripts de Android) está en español e inglés. Por defecto sigue el idioma del dispositivo o del navegador: inglés si empieza por `en`, y español en cualquier otro caso. Para cambiarlo, abre el panel tocando el logotipo de Sniffies y usa el selector **Idioma** (Automático, Español o Inglés). La elección se guarda y se aplica al momento, también en los menús nativos de Android. No cambia los textos propios del sitio de Sniffies.

> **Aviso:** esta aplicación es **no oficial** y no está afiliada, respaldada ni relacionada con Sniffies. Sniffies y sus marcas pertenecen a sus respectivos titulares. Úsala bajo tu propia responsabilidad y revisa las condiciones del servicio.

> ⚠️ **Riesgo de suspensión:** cambiar la ubicación de la cuenta mediante la API puede infringir las condiciones de Sniffies y provocar la **suspensión de la cuenta**. Esta opción está **desactivada por defecto**. Hay que activarla explícitamente en **Ubicaciones**, confirmar cada cambio y esperar al menos **60 segundos** entre cambios. La acción **Volver a mi ubicación real** restaura la ubicación real.

### Funciones
- **1.4.7:** actualizaciones automáticas de scripts OTA firmadas (ECDSA P-256 + verificación SHA-256 por script) al iniciar y cada 6 h más botón **Buscar actualizaciones de scripts** en el panel del Núcleo sin reinstalar el APK; botón **Enviar diagnóstico** (en el panel y en Diagnóstico) que envía solo datos técnicos sanitizados y firmados con HMAC-SHA256, más envío automático opcional al detectar errores (desactivado por defecto, máx. 1 cada 10 min); en iPhone, **Copiar diagnóstico** y actualización automática mediante `@updateURL` / `@downloadURL`.
- **1.4.6:** corrige la pantalla negra en los perfiles (Favoritos ya no altera `position` en `app-profile-panel` y pasa la acción ☆ Favorito al menú «⋯» de la cabecera), mejora el cierre seguro de modales de Plus, hace que **Modo diagnóstico** desactive por completo todos los scripts, estilos y bloqueos nativos (dejando solo el panel), mantiene **Editor de scripts** y **Diagnóstico** siempre visibles en el panel del Núcleo, y aplica al instante el encendido/apagado de scripts desde el gestor.
- **1.4.2:** las fotos de la ficha de perfil ya no se ponen negras. La hidratación de avatares no reemplaza las imágenes ocultas que Sniffies usa para pintar el fondo de la ficha, incluido el sprite de las fotos difuminadas.

- **Cuentas:** al inicio del panel del logotipo muestra la cuenta activa y permite cambiar entre sesiones aisladas, agregar una cuenta, renombrarla o eliminarla. No hace falta abrir la barra de sesiones, que sigue contraída.
- **Chat unificado (Android):** activado por defecto (se puede pausar en el panel). Muestra en una vista de solo lectura de la app las conversaciones de todas las cuentas guardadas, ordenadas por fecha y marcadas con el nombre y color de cada cuenta, respetando los límites del Modo seguro. Para responder, usa **Abrir en esta cuenta**.
- **Fotos públicas:** prioriza las fotos SFW. Si solo hay una foto pública NSFW, la muestra desenfocada hasta que toques **Tocar para ver**. No muestra fotos privadas, restringidas o pendientes. El bloqueo de anuncios conserva los elementos que contienen fotos de Sniffies.
- **Modo seguro:** activado por defecto en el panel del logotipo. No apaga la API: actúa como capa de protección con límite global de peticiones y concurrencia, caché por usuario (5 min para perfiles completos), pausa temporal con retroceso exponencial ante 429/403/5xx o retos de Cloudflare, y respaldo automático al contenido de la página si una ruta falla. Muestra el estado en vivo en el panel.
- Perfiles de navegación aislados, fijados y notas compartidos, favoritos, historial de perfiles y archivo local de chats.
- **Cercanos:** búsqueda paginada de perfiles, búsqueda en el centro actual del mapa y filtros locales.
- **Bandeja rápida:** lectura de conversaciones (con paginación de conversaciones anteriores) y mensajes sin enviar mensajes ni marcarlos como leídos.
- **Explorar (API):** panel de solo lectura con datos de cuenta, unidades (mi/km), última conexión, suscripción (solo estado), notificaciones paginadas, lugares favoritos, clínicas cercanas, grupos de comunidad, favoritos y lista de bloqueados.
- Ocultación de anuncios y avisos de Plus, zoom del mapa, filtros de texto en vivo, ocultación de chats ya iniciados, lista negra y modo compacto.
- **Ubicaciones** en la barra inferior: ubicaciones guardadas, búsqueda, ubicación simulada localmente (geolocalización), indicador de estado y cambio opcional por API.
- **Tweaks** (Native Spacing) y **Detector de medios**, accesibles desde el panel del logotipo.
- Editor de scripts dentro de la app y un userscript combinado para iOS.

### Compilación
Requisitos: JDK 17 o 21, Gradle 8.9, Android SDK 35 (Android Studio Ladybug o superior) y Node.js para regenerar los userscripts. La app requiere Android 8.0 (API 26) o superior; los perfiles aislados necesitan un WebView reciente con `MULTI_PROFILE` (se recomienda WebView 121+).

```bash
cd android
export ANDROID_HOME=/ruta/al/Android/Sdk   # o crea local.properties con sdk.dir=...
gradle :app:assembleDebug
gradle :app:assembleRelease
```

Los APK se generan en `android/app/build/outputs/apk/`. La compilación release no se firma automáticamente: fírmala con tu propia clave, guardada fuera del repositorio. No se incluye el ejecutable de Gradle Wrapper; también puedes generar `gradlew` con `gradle wrapper --gradle-version 8.9`.

Regenerar los paquetes combinados tras editar un script:

```bash
node scripts/build-ios-140.mjs ios/Sniffies.user.js
node scripts/build-ios-userscript.mjs android/app/src/main/assets/userscript.js
```

**iPhone / iOS:** instala [`ios/Sniffies.user.js`](ios/Sniffies.user.js) con Userscripts para Safari. Instrucciones paso a paso, varias cuentas con perfiles de Safari y diferencias con Android: [ios/README.md](ios/README.md). Instalación directa: <https://raw.githubusercontent.com/leoniano1996-arch/sniffies-profiles/main/ios/Sniffies.user.js>. El archivo de iOS 1.3.9 incluye Tweaks y Detector de medios y omite el override de GPS local; `scripts/build-ios-userscript.mjs` genera el paquete genérico y no aplica esas adaptaciones de iOS. El bloqueo de anuncios a nivel de red y los perfiles aislados solo existen en Android.

### Sistema de scripts y API de complementos
Consulta la sección común [Script system / Sistema de scripts](#script-system--sistema-de-scripts).

### Licencia
Este proyecto se distribuye bajo **GNU GPL v3.0** ([LICENSE](LICENSE)). Se eligió GPL-3.0 para mantener la compatibilidad con el trabajo derivado de [OpenGriffies](https://github.com/mitchellorion/OpenGriffies), que también usa GPL-3.0. Los scripts importados `detector.user.js` y `native-spacing.user.js` conservan sus avisos **MIT**; véase [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). `full-suite.user.js` no declara ninguna licencia y se ha excluido de esta publicación; sus funciones fueron reemplazadas por el archivo de chats y el historial. Algunos documentos de `docs/` son notas históricas y pueden describir versiones anteriores.

---



## English

Unofficial Android client that loads Sniffies in a WebView and injects modular userscripts. Version **1.4.7** (versionCode 18). Open the main panel by tapping the **Sniffies logo** (★ badge). Controls live in that panel or in the bottom bar; no floating buttons cover the content.

**Language:** the interface added by the app (logo panel, Nearby, Quick inbox, Favorites, Locations, filters, photos, Tweaks, and the Android script editor) is available in Spanish and English. By default it follows the device or browser language: English if it starts with `en`, otherwise Spanish. To change it, open the panel by tapping the Sniffies logo and use the **Language** selector (Automatic, Spanish, or English). The choice is saved and applied immediately, including in the native Android menus. It does not change Sniffies’ own site text.

> **Disclaimer:** this is an **unofficial** application and is not affiliated with, endorsed by, or connected to Sniffies. Sniffies and its trademarks belong to their respective owners. Use it at your own risk and review the service's terms.

> ⚠️ **Risk of account suspension:** changing your account location through the API may violate Sniffies' terms and result in **account suspension**. This feature is **off by default**. You must explicitly enable it in **Ubicaciones**, confirm every change, and wait at least **60 seconds** between changes. **Volver a mi ubicación real** restores your real location.

### Features
- **1.4.7:** signed over-the-air (OTA) script updates (ECDSA P-256 + per-script SHA-256 verification) on launch and every 6 h plus a manual **Check for script updates** button in the Core panel without reinstalling the APK; **Send diagnostics** button (in the panel and Diagnostics screen) sending technical-only sanitized data signed with HMAC-SHA256, plus opt-in auto-send on script errors (off by default, max 1 per 10 min); on iPhone, **Copy diagnostics** and automatic updates via `@updateURL` / `@downloadURL`.
- **1.4.6:** fixes black profile screens (Favorites no longer mutates `position` on `app-profile-panel` and moves ☆ Favorite into the header «⋯» menu), improves safe Plus modal closing, turns **Diagnostic mode** into a full kill switch for all scripts, styles, and native blocking (keeping only the panel), keeps **Script editor** and **Diagnostics** always visible in the Core panel, and applies script enable/disable toggles immediately.
- **1.4.2:** profile-sheet photos no longer turn black. Avatar hydration no longer rewrites the hidden loader images Sniffies uses to paint the profile background, including the sprite used for blurred photos.

- **Accounts:** the top of the logo panel shows the active account and lets you switch between isolated sessions, add an account, rename it, or delete it. There is no need to open the session bar, which remains collapsed.
- **Unified chat (Android):** on by default (can be toggled in the panel), protected by Safe mode rate limiting. A read-only app view shows conversations from all saved accounts, sorted by date and labeled with each account's name and color. It refreshes when opened or manually. To reply, use **Open in this account**.
- **Public photos:** prefers SFW photos. If only a public NSFW photo exists, it is blurred until you tap **Tap to view**. Private, restricted, and pending photos are excluded. Ad blocking preserves elements containing Sniffies photos.
- **Safe mode:** off by default in the logo panel. Stops API calls made by these scripts, including location changes and unified chat, and keeps visual features. If an endpoint changes or repeatedly fails, Nearby and Quick inbox use the content visible on the page.
- Isolated browsing profiles, shared pinned chats and notes, favorites, viewed-profile history, and a local chat archive.
- **Cercanos:** paginated nearby-profile search, search at the current map center, and local filters.
- **Bandeja rápida:** read conversations and messages without sending messages or marking them as read.
- Ad and Plus-prompt hiding, map zoom, live text filters, hiding of already-started chats, blacklist, and compact mode.
- **Ubicaciones** in the bottom bar: saved locations, search, local geolocation override, status indicator, and optional API location change.
- **Tweaks** (Native Spacing) and **Detector de medios** (media detector), available from the logo panel.
- In-app script editor and a combined userscript for iOS.

### Building
Requirements: JDK 17 or 21, Gradle 8.9, Android SDK 35 (Android Studio Ladybug or newer), and Node.js to regenerate userscripts. The app requires Android 8.0 (API 26) or newer; isolated profiles need a recent WebView with `MULTI_PROFILE` (WebView 121+ recommended).

```bash
cd android
export ANDROID_HOME=/path/to/Android/Sdk   # or create local.properties with sdk.dir=...
gradle :app:assembleDebug
gradle :app:assembleRelease
```

APKs are written to `android/app/build/outputs/apk/`. Release builds are not signed automatically: sign them with your own key, stored outside the repository. The Gradle Wrapper executable is not included; you can also generate `gradlew` with `gradle wrapper --gradle-version 8.9`.

Regenerate the combined bundles after editing a script:

```bash
node scripts/build-ios-140.mjs ios/Sniffies.user.js
node scripts/build-ios-userscript.mjs android/app/src/main/assets/userscript.js
```

**iPhone / iOS:** install [`ios/Sniffies.user.js`](ios/Sniffies.user.js) with Userscripts for Safari. Step-by-step instructions, multiple accounts via Safari profiles, and differences from Android: [ios/README.md](ios/README.md) (Spanish). Direct install: <https://raw.githubusercontent.com/leoniano1996-arch/sniffies-profiles/main/ios/Sniffies.user.js>. The iOS 1.3.9 file bundles Tweaks and the media detector and leaves out the local GPS override; `scripts/build-ios-userscript.mjs` produces the generic bundle and does not apply those iOS adaptations. Network-level ad blocking and isolated profiles are Android-only.

### Script system and add-on API
See the shared section [Script system / Sistema de scripts](#script-system--sistema-de-scripts).

### License
This project is distributed under **GNU GPL v3.0** ([LICENSE](LICENSE)). GPL-3.0 was chosen to remain compatible with work derived from [OpenGriffies](https://github.com/mitchellorion/OpenGriffies), which is also GPL-3.0. The imported scripts `detector.user.js` and `native-spacing.user.js` retain their **MIT** notices; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). `full-suite.user.js` declares no license and has been excluded from this publication; its features were replaced by the chat archive and history. Some files in `docs/` are historical notes and may describe earlier versions.

---

## Script system / Sistema de scripts

**ES:** Los scripts están en \`android/app/src/main/assets/scripts/\`. \`manifest.json\` define para cada uno \`id\`, \`file\`, \`name\`, \`order\` y \`enabled\`. \`00-core.js\` se carga primero y crea \`window.SNF\`; el resto se ejecuta por orden. Cada script está aislado: un error solo afecta a ese script y se registra en \`window.__snfScriptErrors\`. Los scripts importados incluidos se declaran en \`scripts/imported/manifest.json\`. También puedes crear o editar scripts desde el gestor de la app. Los que deben engancharse antes de que cargue la página requieren guardar y recargar. Haz que los complementos sean idempotentes y coloca sus controles en el panel del logotipo.

**EN:** Scripts live in \`android/app/src/main/assets/scripts/\`. \`manifest.json\` defines each script's \`id\`, \`file\`, \`name\`, \`order\`, and \`enabled\`. \`00-core.js\` loads first and creates \`window.SNF\`; the remaining scripts run in order. Each script is isolated: an error affects only that script and is recorded in \`window.__snfScriptErrors\`. Bundled imported scripts are declared in \`scripts/imported/manifest.json\`. You can also create or edit scripts in the app's script manager. Scripts that must hook into the page before it loads need to be saved with a reload. Make add-ons idempotent and put their controls in the logo panel.

| API | Español | English |
| --- | --- | --- |
| \`SNF.version\` | Versión del núcleo | Core version |
| \`SNF.onRow(cb)\` | \`cb(row, id)\` por cada fila de chat | \`cb(row, id)\` for each chat row |
| \`SNF.onMap(cb)\` | \`cb(map)\` al capturar un mapa MapLibre | \`cb(map)\` when a MapLibre map is captured |
| \`SNF.onTick(cb)\` | \`cb(rows)\` en cada pasada del observador | \`cb(rows)\` on each observer pass |
| \`SNF.addPanelItem(label, fn, opts)\` | Botón en el panel; \`opts\`: \`id\`, \`top\`, \`accent\` | Panel button; \`opts\`: \`id\`, \`top\`, \`accent\` |
| \`SNF.addPanelSection(title)\` | Devuelve una sección del panel | Returns a panel section |
| \`SNF.addPanelToggle(key, label, defaultOn)\` | Crea un interruptor ligado a los ajustes compartidos | Creates a toggle bound to shared settings |
| \`SNF.storage.get/set(key, ...)\` | Almacenamiento nativo o \`localStorage\` | Native storage or \`localStorage\` |
| \`SNF.onStorage(cb)\` | \`cb(key, value)\` cuando cambia el almacenamiento | \`cb(key, value)\` when storage changes |
| \`SNF.settings.get/set\` | Ajustes compartidos | Shared settings |
| \`SNF.registerSheet(id, closeFn)\` / \`SNF.unregisterSheet(id)\` | Cierra la hoja con el botón Atrás de Android | Closes the sheet with Android Back |
| \`SNF.maps()\`, \`SNF.retryMaps()\` | Mapas capturados | Captured maps |
| \`SNF.idOf\`, \`SNF.nameOf\`, \`SNF.chatRows()\` | Datos de filas de chat | Chat row data |
| \`SNF.openPanel()\`, \`SNF.toast(msg)\`, \`SNF.refresh()\` | Abrir panel, mostrar aviso, actualizar | Open panel, show a message, refresh |

\`05-api.js\` expone \`SNF.api\`, que usa la sesión del WebView y una lista restringida de hosts y endpoints. / \`05-api.js\` exposes \`SNF.api\`, which uses the WebView session and a restricted set of hosts and endpoints.

| API | Español | English |
| --- | --- | --- |
| \`SNF.api.request(method, path, {query, body, timeoutMs})\` | Promesa con \`ok\`, \`status\`, \`data\` o \`message\` | Promise resolving to \`ok\`, \`status\`, \`data\`, or \`message\` |
| \`SNF.api.onResponse(cb)\` | \`cb({path, url, data, status})\` | \`cb({path, url, data, status})\` |
| \`SNF.api.normalizeProfile/normalizeInbox/normalizeMessages\` | Normaliza respuestas | Normalizes responses |
| \`SNF.api.lookupPerson/lookupName/lookupAvatar(id)\` | Consulta el directorio compartido | Looks up the shared directory |
| \`SNF.api.directory()\`, \`SNF.api.cache\`, \`SNF.api.clearCaches()\` | Directorio y caché | Directory and cache |

\`\`\`js
// ==UserScript==
// @name         Contador de filas / Row counter
// @summary      Muestra cuántas filas de chat hay.
// @version      1.0.0
// ==/UserScript==
(function () {
  var SNF = window.SNF;
  if (!SNF || document.getElementById('my-row-counter')) return;
  var box = document.createElement('div');
  box.id = 'my-row-counter';
  SNF.addPanelSection('Contador / Counter').appendChild(box);
  SNF.onTick(function (rows) {
    box.textContent = 'Filas / Rows: ' + rows.length;
  });
})();
\`\`\`

**ES:** Para incluir un complemento en la app, guarda su archivo en \`assets/scripts/\`, añade una entrada a \`manifest.json\` con un orden mayor que 0 y regenera los paquetes. Puedes adjuntar la sección directamente a \`#snf-sections\` o crearla cuando \`#snf-panel\` exista.

**EN:** To bundle an add-on, save its file in \`assets/scripts/\`, add an entry to \`manifest.json\` with an order greater than 0, and regenerate the bundles.

**Diagnóstico / Diagnostics:** \`snfDiag()\` en la consola / in the console. See [docs/ADDONS.md](docs/ADDONS.md), [docs/SCRIPTS.md](docs/SCRIPTS.md), and [docs/SELECTORS.md](docs/SELECTORS.md).
