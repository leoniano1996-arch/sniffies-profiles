# 03 — Modo seguro y respaldo cuando falla la API

## Nombre
Control de salud de la API, respaldo con el contenido de la página y «Modo seguro».

## Propósito
Mantener utilizable Sniffies Profiles cuando Sniffies cambia una ruta o responde con errores, y proteger todas las llamadas a la API con «Modo seguro» activo por defecto (desde 1.4.1: límite global de ritmo y concurrencia, caché, retroceso exponencial con pausa ante 429/403/5xx/Cloudflare y respaldo automático a la página sin apagar la API). También explica cómo distribuir una corrección como actualización de scripts.

## Frecuencia / activador
- **Automático:** durante el uso normal, en cada llamada de la app a la API.
- **Manual:** cuando el usuario activa o desactiva **Modo seguro**.
- **Verificación:** antes de publicar cualquier versión que cambie `05-api.js` o una función que use la API, y después de [02](02-vigilar-rutas-api-sniffies.md) si se detectó un cambio crítico.

## Requisitos previos
- Versión **1.4.0 o posterior**. Las versiones 1.3.x no tienen este control de salud.
- Código: `android/app/src/main/assets/scripts/05-api.js` (funciones `request`, `ensureAuth`, `recordHealth`, `expectedShape`, `isSafeMode` y `setSafeMode`); funciones consumidoras `91-nearby.js`, `92-inbox.js`, `93-unified-inbox.js`, `98-locations.js` y las de fotos.
- Migraciones de Android: `android/app/src/main/java/com/sniffies/profiles/ScriptStore.kt`.
- Para verificar: Node.js, Chrome o Chromium y las pruebas locales descritas en [04](04-compilar-y-publicar.md). No se necesita una cuenta real de Sniffies si se usan respuestas simuladas.
- Para publicar: acceso autorizado a https://github.com/leoniano1996-arch/sniffies-profiles con la cuenta `leoniano1996-arch`.

## Comportamiento especificado

### Control de salud por ruta
Cada ruta se controla por separado mediante la combinación de método y ruta, por ejemplo `GET:/api/messages`. Por eso, un fallo en `GET /api/visitor/current/location` no es lo mismo que un fallo en su `PUT`.

| Situación | Resultado |
| --- | --- |
| Respuesta correcta con el formato esperado | Se muestran los datos y el contador de errores consecutivos vuelve a cero. Una lista válida vacía es una respuesta correcta. |
| **HTTP 404** (no encontrado) o **HTTP 410** (eliminado) | La ruta queda marcada como no disponible de inmediato. |
| Respuesta correcta con **formato inesperado** (por ejemplo, HTML, JSON inválido o campos obligatorios ausentes) | La ruta queda marcada como no disponible de inmediato. Comprueba `expectedShape` al adaptar una ruta. |
| **3 errores consecutivos** en la misma ruta (errores de red, tiempo de espera, 5xx, etc.) | La ruta queda marcada como no disponible. |
| **401**, o **205** al consultar la cuenta actual | Se pide iniciar sesión. Cerrar sesión no significa que la API haya cambiado y no cuenta como cambio de API. |
| **403** o **429** | Se respeta la pausa existente (`Retry-After` o espera progresiva) y se usa la página mientras tanto. Estos errores también suman al contador de la ruta. |

Cuando una ruta se marca como no disponible:
1. Las siguientes llamadas de esa ruta **no salen a la red** y devuelven un error con código `api-changed`.
2. La función muestra el contenido que ya existe en la página de Sniffies: perfiles del mapa, conversaciones visibles o mensajes del chat abierto.
3. Aparece un aviso dentro de la vista afectada: **«La API cambió; usando la página»** (en inglés, «The API changed; using the page»).
4. Las demás rutas siguen funcionando. Si falla la consulta de la cuenta actual, las funciones que dependen de ella también usan el contenido de la página.
5. El estado se guarda por sesión en `sessionStorage`, con la clave `snf.apiHealth.v1:` seguida del identificador de sesión. No se repiten consultas automáticamente.
6. Nunca se repite automáticamente un cambio de ubicación ni otra escritura.

### Interruptor «Modo seguro»
- Está en el panel que se abre tocando el **logotipo de Sniffies**, cerca de la parte superior.
- **Desactivado por defecto.** La elección del usuario se conserva al recargar: en Android mediante el almacenamiento nativo (`SafeMode.kt`), y como alternativa y en iPhone mediante `localStorage` con la clave `snf.safeMode.v1`.
- Al activarlo, **se desactivan todas las llamadas a la API de los scripts**: Cercanos, perfiles completos, fotos de respaldo, bandeja, mensajes, chat unificado de otras cuentas y lectura o cambio de ubicación. Se cancelan las peticiones en curso y se bloquean las que están en cola.
- Quedan las funciones visuales y locales: quitar anuncios, favoritos, filtros, organización de la interfaz, etc. Las vistas que dependían de la API muestran contenido de la página y el aviso **«Modo seguro activado: solo funciones visuales.»**
- La propia página de Sniffies puede seguir haciendo sus peticiones normales. El modo seguro no las bloquea.
- Al desactivarlo, la app vuelve a consultar la API cuando el usuario abre una función, salvo las rutas que sigan marcadas como no disponibles.
- En Android, el gestor **Scripts** también tiene un botón **Modo seguro**. Además de lo anterior, ese ajuste hace que, al volver a cargar, se ejecuten solo el núcleo y los scripts incluidos en la app.

## Pasos para verificar
1. Usa siempre una página de prueba local con datos ficticios. Empieza cada caso con un perfil de navegador limpio.
2. Genera los paquetes y comprueba la sintaxis:
```bash
for f in android/app/src/main/assets/scripts/*.js; do node --check "$f" || break; done
```
3. Ejecuta las pruebas de [04](04-compilar-y-publicar.md) para Android e iPhone.
4. En el entorno de prueba, sustituye la respuesta simulada de una ruta y abre la función correspondiente. Repite para cada caso:
   - **Normal:** respuesta 200 con el formato de `expectedShape`. Debe mostrar los datos sin aviso.
   - **Vacío:** por ejemplo, `{"messages":[]}` para mensajes. No debe marcar la ruta como fallida.
   - **404 y 410:** una sola respuesta debe marcar la ruta. Vuelve a abrir la función y comprueba que no se hizo otra petición.
   - **Formato inesperado:** respuesta 200 con HTML o con `{"inesperado":true}`. Debe activar el respaldo.
   - **Errores consecutivos:** responde 500 dos veces; la ruta aún no debe estar bloqueada. Después responde correctamente y confirma que el contador vuelve a cero. En otro caso, responde 500 tres veces seguidas y confirma el bloqueo.
   - **Sesión cerrada:** 401 debe pedir iniciar sesión sin marcar la ruta como cambiada.
   - **Límite:** 429 debe provocar una pausa y no debe generar reintentos inmediatos.
5. Para consultar el estado en la consola de la página de prueba:
```js
SNF.api.health()
SNF.api.safeMode()
window.__snfScriptErrors
```
6. Comprueba que la vista muestra contenido de la página y un aviso visible, sin superponerse a otros controles, en español e inglés.
7. **Modo seguro:** en una instalación limpia, confirma que el interruptor está desactivado. Actívalo desde el panel, limpia el registro de peticiones y abre Cercanos, un perfil, la bandeja, una conversación, el chat unificado (Android) y Ubicaciones. Ninguna llamada iniciada por los scripts debe salir, incluido `PUT /api/visitor/current/location`. Recarga y confirma que sigue activado.
8. Desactiva el modo seguro, abre una función y confirma que las llamadas permitidas vuelven a funcionar.

## Cómo distribuir una corrección como actualización de scripts
1. **Localiza la causa.** Si cambió una ruta o un formato, sigue [02](02-vigilar-rutas-api-sniffies.md). Si el problema es urgente, indica al usuario que active **Modo seguro**.
2. **Edita el script correspondiente** en `android/app/src/main/assets/scripts/`. Conserva su `id` en `manifest.json`. Sube `@version` en la cabecera del script. Si añades una función nueva, créala como script separado y añádela al manifiesto, con un nombre, un resumen y una descripción.
3. **Prepara la migración en `ScriptStore.kt`.**
   - En `load()`, un script incluido que el usuario **no** editó toma el código nuevo del APK. Un script con `edited = true` conserva el código del usuario.
   - Para los scripts importados incluidos (`import-native-spacing` y `import-detector`), o si hace falta otra acción puntual, añade una migración nueva, por ejemplo `migrate141()`, copiando el patrón de `migrate139()` o `migrate140()`.
   - Usa una clave única, por ejemplo `migrated141`, para que se ejecute una sola vez, y llámala desde `load()` después de las migraciones anteriores.
   - Actualiza únicamente los scripts donde `!s.edited`. Conserva el estado `enabled`, los ajustes y los scripts creados por el usuario. No reutilices ni elimines migraciones anteriores.
   - Si un script editado por el usuario necesita la corrección, no lo sobrescribas: avisa al propietario para que copie su versión y combine los cambios.
4. **Aplica sin reinstalar, si es solo JavaScript** (Android):
   1. Entrega al usuario el archivo individual corregido desde el repositorio.
   2. En el teléfono: tocar el logotipo › **Cuentas** › **Administrar** › **Editor de scripts**.
   3. Abrir el mismo script, usar **Copiar** para guardar una copia de respaldo y luego **Cargar archivo** o **Pegar**.
   4. Pulsar **Guardar y recargar**.
   - Atención: guardar desde el editor marca el script como **editado**, y las siguientes versiones del APK ya no lo actualizarán solas. Para que vuelva a recibir actualizaciones automáticas, el usuario puede usar **Restaurar** después de instalar un APK que ya contenga la corrección. `Restaurar` borra la versión guardada en el teléfono, así que pide confirmación y guarda antes una copia.
   - El botón **Buscar actualización** solo informa si existe otra versión; no la instala.
   - Si la corrección afecta a código Kotlin o depende de una migración nativa nueva, hace falta un APK.
5. **Reconstruye el script de iPhone.** Desde la raíz del repositorio, usa el generador específico más reciente de `scripts/` (el 31 de diciembre de 2026, `scripts/build-ios-140.mjs` en la copia de trabajo):
```bash
SNF_ROOT="$PWD" node scripts/build-ios-140.mjs ios/Sniffies.user.js
node --check ios/Sniffies.user.js
```
   Sube la versión (`VERSION`) del generador para que Userscripts detecte la actualización. En cada versión nueva, copia este generador con el número correspondiente o actualiza el actual. Detalles en [04](04-compilar-y-publicar.md).
6. Prueba, publica según [04](04-compilar-y-publicar.md) y comprueba que el script publicado está disponible en:
   https://raw.githubusercontent.com/leoniano1996-arch/sniffies-profiles/main/ios/Sniffies.user.js
7. En iPhone, el usuario actualiza desde **Userscripts** o abre ese enlace e instala encima. Debe hacerlo en cada perfil de Safari donde use el script. No borres los datos de Safari, porque ahí se guardan sus ajustes.
8. Cierra y vuelve a abrir la sesión del navegador o la app para que el estado anterior de las rutas no siga bloqueando la ruta corregida, y repite las pruebas.

## Exclusiones y reglas de seguridad
- No desactives el control de salud ni la lista de rutas y servidores permitidos para «arreglar» un fallo.
- No cambies el valor predeterminado de **Modo seguro** ni modifiques la elección guardada del usuario durante una migración.
- No borres scripts editados por el usuario ni restaures scripts sin su confirmación.
- El respaldo solo lee contenido visible de la página. No envía mensajes, no marca conversaciones como leídas y no cambia ubicaciones.
- No publiques datos reales obtenidos durante las pruebas.
- Respeta las exclusiones de [01](01-revision-diaria-opengriffies.md) y la licencia GPL-3.0.

## Criterio de éxito
- Cada caso de la tabla produce el resultado indicado en Android y en iPhone.
- Una ruta fallida deja de recibir llamadas y la vista muestra contenido de la página con un aviso.
- El modo seguro está desactivado en instalaciones nuevas y, al activarlo, bloquea todas las llamadas a la API de los scripts.
- Al actualizar, los scripts no editados reciben la corrección y los editados por el usuario se conservan.

## Qué informar y cuándo guardar silencio
- La propia app informa al usuario mediante el aviso dentro de la vista. No hace falta enviar un mensaje externo por cada fallo aislado.
- Informa al propietario, en español, si una prueba falla, si varias rutas dejan de funcionar o si publicaste una corrección. Incluye la ruta o función afectada, las pruebas y los enlaces.
- **Guarda silencio** si la verificación rutinaria pasa y no se publicó ningún cambio. Si la verificación forma parte de una publicación, incluye su resultado en el informe de esa versión.

## Recuperación ante fallos comunes
| Problema | Qué hacer |
| --- | --- |
| La ruta sigue no disponible después de corregirla | El estado puede seguir guardado en `sessionStorage`. Cierra completamente la app o la pestaña y abre una sesión nueva. En una página de prueba, elimina solo las claves que empiezan por `snf.apiHealth.v1:` y recarga. No borres todo el almacenamiento del usuario. |
| Una respuesta válida se marca como formato inesperado | Compara la estructura con `expectedShape` usando datos simulados o anonimizados. Ajusta la validación sin aceptar cualquier respuesta. |
| Tras instalar un APK sigue el código anterior | El usuario editó ese script. Guarda una copia y combina los cambios manualmente, o usa **Restaurar** con su permiso. |
| iPhone sigue con la versión anterior | Revisa `@updateURL` y `@downloadURL`, y que `@version` haya aumentado. La caché de GitHub raw puede tardar unos minutos. Reinstala desde el enlace directo en el perfil de Safari correcto. |
| El generador de iPhone da `locations patch mismatch` | Cambió `98-locations.js`. Ajusta las sustituciones de `patchLocations` en el generador; no uses una salida incompleta. |
| Error `Unexpected identifier` en Android | Revisa el envoltorio `ScriptStore.wrap` y ejecuta `mkdir -p /tmp/bundlecheck && python3 scripts/check-bundle.py`; después comprueba los archivos de `/tmp/bundlecheck/parts/` con `node --check`. |
| La corrección nueva rompe la app | Activa Modo seguro y publica una reversión con una versión **superior** a la defectuosa, siguiendo [04](04-compilar-y-publicar.md). No desinstales la app del usuario, porque perdería sus datos locales. |
