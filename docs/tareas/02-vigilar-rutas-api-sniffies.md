# 02 — Vigilar rutas de la API de Sniffies

## Nombre
Vigilancia diaria de las rutas y servidores que usa Sniffies.

## Propósito
Detectar si Sniffies cambió o eliminó alguna de las rutas que utiliza Sniffies Profiles, para adaptar la app o dejar que use el contenido normal de la página ([03](03-modo-seguro-y-respaldo-api.md)). Sniffies no ofrece una API pública oficial; esta app usa la sesión normal del usuario dentro de la página.

## Frecuencia / activador
- Todos los días, en la misma ejecución de las **9:00 AM America/Denver**, después de [01](01-revision-diaria-opengriffies.md). Ejecútala aunque OpenGriffies no tenga cambios.
- También cuando el propietario informe que Cercanos, la bandeja, las fotos o la ubicación dejaron de funcionar.
- Como máximo una revisión automática al día, más un reintento si falla.

## Requisitos previos
- Repositorio: https://github.com/leoniano1996-arch/sniffies-profiles.
- Herramientas: Python 3 (biblioteca estándar) y, para publicar cambios, las herramientas de [04](04-compilar-y-publicar.md).
- La descarga diaria usa la página pública y **no necesita iniciar sesión** ni cookies.
- Solo para buscar manualmente una ruta de reemplazo: un navegador de escritorio (Chrome, Edge o Firefox) en el que el propietario inicia sesión él mismo.
- Archivo principal de la app: `android/app/src/main/assets/scripts/05-api.js`.
- **Archivo de referencia (baseline):** `/workspace/tareas-automaticas/estado/sniffies-api-baseline.json` en la máquina del mantenedor. En otra máquina, usa una carpeta privada fuera del repositorio. Si el archivo no existe, la primera ejecución correcta lo crea.

## Rutas y servidores que usa la app
| Método y ruta | Uso | Archivos principales |
| --- | --- | --- |
| `POST /api/authenticate/current` | Identificar la cuenta con sesión iniciada | `05-api.js` |
| `POST /api/advanced-filter/search` | Cercanos | `91-nearby.js` |
| `POST /api/user/full` | Perfil completo y fotos | `05-api.js`, `91-nearby.js` |
| `GET /api/v2/post-authentication/chat-data` | Lista de conversaciones | `92-inbox.js` |
| `GET /api/messages` | Leer mensajes sin marcarlos como leídos | `92-inbox.js` |
| `GET /api/visitor/current/location` | Leer la ubicación actual | `98-locations.js` |
| `PUT /api/visitor/current/location` | Cambiar la ubicación, solo si el usuario lo activó y confirma | `98-locations.js` |

Los archivos están en `android/app/src/main/assets/scripts/`.
- Servidor de la API: **`uswapi.sniffies.com`**. `05-api.js` tiene además otros servidores regionales permitidos y aprende cuál usa la página. El 31 de diciembre de 2026, su valor inicial en la copia de trabajo era `uswapi2.sniffies.com`. Comprueba `ALLOWED_HOSTS` antes de cambiarlo.
- Servidor de imágenes: **`profile.sniffiesassets.com`**. Las URL se construyen en `photoUrlFromPath` y `thumbnailUrl` de `05-api.js`.

Antes de cada revisión, compara esta tabla con `ALLOWED_ENDPOINTS` en la versión actual, por si se añadieron o cambiaron rutas.

## Pasos

### 1. Descargar el código público y extraer rutas
Guarda el siguiente programa como `/workspace/tareas-automaticas/estado/vigilar-api.py` (crea la carpeta si no existe). Descarga la página pública, su paquete JavaScript y los módulos que referencia. Solo conserva listas de rutas y servidores; no guarda el código descargado.

```python
#!/usr/bin/env python3
import json, re, sys, time
from collections import deque
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

STATE = Path(__file__).resolve().parent
BASE = STATE / 'sniffies-api-baseline.json'
CURRENT = STATE / 'sniffies-api-current.json'
START = 'https://sniffies.com/'
MAX_FILES = 200
USED = [
    '/api/authenticate/current',
    '/api/advanced-filter/search',
    '/api/user/full',
    '/api/v2/post-authentication/chat-data',
    '/api/messages',
    '/api/visitor/current/location',
]

def allowed(url):
    p = urlparse(url)
    h = (p.hostname or '').lower()
    return p.scheme == 'https' and (h == 'sniffies.com' or h.endswith('.sniffies.com') or h.endswith('.sniffiesassets.com'))

def get(url):
    req = Request(url, headers={'User-Agent': 'Mozilla/5.0'})
    with urlopen(req, timeout=30) as r:
        if not allowed(r.geturl()):
            raise RuntimeError('redirección fuera de los dominios esperados')
        return r.read().decode('utf-8', 'replace'), r.geturl()

try:
    html, final = get(START)
except Exception as e:
    sys.exit('No se pudo descargar la página; conserva la referencia: ' + str(e))

queue = deque()
for tag in re.findall(r'<(?:script|link)\b[^>]*>', html, re.I):
    for m in re.finditer(r'''(?:src|href)\s*=\s*["']([^"']+)["']''', tag, re.I):
        if re.search(r'\.m?js(?:\?|$)', m.group(1)):
            queue.append(urljoin(final, m.group(1)))

seen, routes, hosts = set(), set(), set()

def collect(text):
    text = text.replace('\\/', '/')
    for m in re.finditer(r'/api/[A-Za-z0-9_./-]*', text):
        route = m.group(0).rstrip('./')
        if route != '/api':
            routes.add(route)
    for m in re.finditer(r'\b(?:[A-Za-z0-9-]+\.)+sniffies(?:assets)?\.com\b', text, re.I):
        hosts.add(m.group(0).lower())

collect(html)
while queue:
    url = queue.popleft().split('#')[0]
    if url in seen or not allowed(url):
        continue
    if len(seen) >= MAX_FILES:
        sys.exit('Se alcanzó el límite de archivos; conserva la referencia anterior.')
    seen.add(url)
    try:
        js, got = get(url)
    except Exception as e:
        sys.exit('Descarga incompleta; conserva la referencia anterior: ' + url + ' : ' + str(e))
    collect(js)
    # Se buscan referencias entre comillas a otros archivos JavaScript.
    for m in re.finditer(r'''["']([A-Za-z0-9_@./-]+\.m?js)["']''', js):
        ref = m.group(1)
        if ref.startswith(('./', '../', '/')):
            queue.append(urljoin(got, ref))
        elif re.match(r'(chunk|main|polyfills|runtime)[-.]', ref):
            queue.append(urljoin(START, ref))
    time.sleep(0.2)

if not seen or not routes:
    sys.exit('No se encontraron scripts o rutas; puede ser una página de verificación. Conserva la referencia anterior.')

data = {'checkedAt': datetime.now(timezone.utc).isoformat(), 'files': len(seen), 'routes': sorted(routes), 'hosts': sorted(hosts)}
text = json.dumps(data, indent=2, ensure_ascii=False) + '\n'
CURRENT.write_text(text, encoding='utf-8')

def save_base():
    tmp = BASE.with_suffix('.tmp')
    tmp.write_text(text, encoding='utf-8')
    tmp.replace(BASE)

if len(sys.argv) > 1 and sys.argv[1] == '--accept':
    save_base()
    print('Referencia actualizada.')
    sys.exit(0)

if not BASE.exists():
    save_base()
    print('Referencia inicial creada con', len(routes), 'rutas.')
    for r in USED:
        if r not in routes:
            print('No encontrada en la referencia inicial:', r)
    sys.exit(0)

old = json.loads(BASE.read_text(encoding='utf-8'))
changes = 0
for kind in ('routes', 'hosts'):
    before, after = set(old[kind]), set(data[kind])
    for label, values in (('AÑADIDO', after - before), ('ELIMINADO', before - after)):
        for v in sorted(values):
            mark = ' [LA APP LO USA]' if v in USED or v in ('uswapi.sniffies.com', 'profile.sniffiesassets.com') else ''
            print(label, kind + ':', v + mark)
            changes += 1
print('Cambios:', changes)
```

Ejecuta:
```bash
python3 /workspace/tareas-automaticas/estado/vigilar-api.py
```

La primera ejecución crea la referencia. Si una ruta usada por la app ya falta en esa primera extracción, anótalo como limitación: puede estar construida por partes o en un módulo que solo se carga tras iniciar sesión. No concluyas por eso que la ruta dejó de funcionar.

### 2. Interpretar las diferencias
1. Si no hay diferencias, termina sin publicar nada.
2. Separa los cambios en:
   - **Críticos:** desaparece o cambia una ruta de la tabla, un servidor de la API permitido o el servidor de imágenes.
   - **Relacionados:** aparece una ruta con nombre parecido, por ejemplo una versión nueva de una ruta existente.
   - **Irrelevantes:** rutas o servidores que la app no usa.
3. Si aparece un cambio crítico, repite la descarga una vez más tarde para descartar un despliegue a medias.
4. La extracción solo muestra texto. Que una ruta exista en el JavaScript no indica su método HTTP ni el formato de los datos, y que no aparezca no prueba que haya sido eliminada.
5. Si los cambios son irrelevantes, acepta la nueva referencia con `python3 /workspace/tareas-automaticas/estado/vigilar-api.py --accept`.
6. Si son críticos, **no aceptes** la nueva referencia hasta resolverlos o hasta que el propietario decida dejarlos pendientes. Anota en un archivo privado que ya avisaste, para no repetir el mismo informe cada día.

### 3. Buscar una ruta de reemplazo con las herramientas del navegador
Haz esto solo si una función existente dejó de funcionar o se confirmó que cambió su ruta. Revisa primero los cambios recientes de OpenGriffies.

1. Abre Chrome o Edge en una computadora y entra en https://sniffies.com.
2. Pulsa **F12** (o Ctrl+Shift+I; en Mac, Cmd+Option+I) y abre la pestaña **Network / Red**.
3. Activa **Preserve log / Conservar registro**, elige el filtro **Fetch/XHR** y escribe `/api/` en el campo de filtro.
4. El propietario inicia sesión con su propia cuenta. Si ya estaba dentro, recarga la página con las herramientas abiertas.
5. Realiza una sola vez la acción que falla: abrir un perfil, buscar perfiles cercanos, abrir la lista de chats, abrir una conversación o consultar la ubicación. No cambies la ubicación solo para esta comprobación.
6. Selecciona la petición nueva y anota únicamente:
   - URL sin parámetros personales, método HTTP y código de respuesta (**Headers / Encabezados**);
   - nombres de los parámetros y estructura de la petición (**Payload / Carga útil**);
   - estructura de la respuesta (**Response / Respuesta** o **Preview / Vista previa**): nombres de campos y tipos.
7. Para las fotos, cambia al filtro **Img**, abre un perfil y anota solo el dominio desde el que se cargan las imágenes públicas.
8. Cierra las herramientas. No uses «Copy as cURL», no guardes archivos HAR y no copies cookies, tokens, mensajes, fotos ni ubicaciones reales.

### 4. Actualizar la lista permitida de 05-api.js
1. Abre `android/app/src/main/assets/scripts/05-api.js`.
2. En `ALLOWED_ENDPOINTS`, cada entrada tiene el formato exacto `'MÉTODO:/api/ruta': true`. Sustituye solo la entrada afectada. Ejemplo ilustrativo (no es una ruta comprobada):
```js
// antes
'GET:/api/messages': true,
// después, solo si se confirmó este reemplazo
'GET:/api/v3/messages': true,
```
3. Actualiza `OBSERVED_PATHS`, que contiene las rutas cuyo tráfico de la propia página se reutiliza.
4. Busca todas las demás apariciones de la ruta anterior y actualízalas en el mismo cambio:
```bash
grep -rnF '/api/messages' android/app/src/main --exclude=userscript.js
```
   Revisa sobre todo `emitObserved`, `hookNetworkOnce`, `request`, `ensureAuth`, `unifiedRead`, los scripts de cada función, las validaciones de salud de la API y cualquier lista duplicada en el código nativo Kotlin.
5. Adapta el cuerpo o los parámetros de la petición y las funciones `normalizeProfile`, `normalizeInbox` o `normalizeMessages` si cambió el formato.
6. Si cambió el servidor de la API, añade el nombre exacto a `ALLOWED_HOSTS` solo cuando sea un subdominio HTTPS de Sniffies confirmado. No uses comodines. Revisa también `apiHost` y `scanResources`.
7. Si cambió el servidor de imágenes, busca `profile.sniffiesassets.com` en JavaScript y Kotlin y actualiza también las excepciones del bloqueador de anuncios, para no bloquear fotos legítimas.
8. Si conservas temporalmente la ruta antigua como alternativa, limita el cambio a lecturas. Nunca repitas automáticamente una escritura como `PUT`, porque podría aplicarse dos veces.
9. Incrementa `@version` en la cabecera del script modificado. Prepara la migración de [03](03-modo-seguro-y-respaldo-api.md).
10. Prueba con respuestas simuladas: respuesta correcta, lista vacía, 404/410 y formato inesperado. Después publica según [04](04-compilar-y-publicar.md), incluyendo el script de iPhone.
11. Actualiza la tabla de este documento y acepta la nueva referencia con `--accept`.

## Exclusiones y reglas de seguridad
- Descarga solo recursos públicos y una vez al día. Si el sitio responde 401, 403, 429, un captcha o una verificación de Cloudflare, **detente** y reintenta al día siguiente. No intentes eludir esas protecciones.
- No llames a rutas de la API durante la revisión automática, no recopiles perfiles ni mensajes y no pruebes escrituras.
- No añadas rutas nuevas solo porque aparezcan en el código. Añade únicamente lo necesario para mantener una función existente.
- No subas al repositorio el HTML ni el JavaScript descargados de Sniffies, ni capturas de red. Publica, como mucho, la descripción del cambio.
- Mantén `credentials: 'include'` dentro de la página, la lista estricta de servidores, el máximo de concurrencia y las pausas ante 403/429. No leas ni exportes cookies.
- Respeta las exclusiones de [01](01-revision-diaria-opengriffies.md). Los términos de Sniffies prohíben herramientas y API no autorizadas; usar estas rutas implica riesgo de suspensión.

## Criterio de éxito
- Existe una referencia válida y la comparación del día terminó con una descarga completa.
- Cualquier cambio en rutas o servidores usados por la app quedó identificado.
- Si fue necesario adaptar la app, la corrección pasó las pruebas y se publicó para Android e iPhone. Si no pudo corregirse, la app sigue mostrando el contenido de la página.

## Qué informar y cuándo guardar silencio
- Informa en español cuando cambie una ruta o un servidor que usa la app, cuando varias revisiones seguidas fallen o cuando publiques una corrección. Indica qué cambió, qué función afecta, qué se hizo y los enlaces.
- **Guarda silencio** si no hay cambios. Si solo cambiaron rutas que la app no usa, actualiza la referencia privada y guarda silencio.
- No repitas un aviso ya enviado sobre el mismo cambio, salvo que empeore o se resuelva.

## Recuperación ante fallos comunes
| Problema | Qué hacer |
| --- | --- |
| Error de red o tiempo de espera | Reintenta una vez después de unos minutos. El programa no modifica la referencia si falla. |
| 403, 429, captcha o página de verificación | Detén la revisión. Conserva la referencia y vuelve a intentarlo al día siguiente. No eludas el bloqueo. |
| No se encuentran scripts | Revisa el código fuente público de la página (**Ver código fuente**, Ctrl+U) y ajusta las expresiones que buscan archivos JavaScript. |
| Se alcanza el límite de 200 archivos | Comprueba si se están descargando archivos ajenos a la aplicación. Si los archivos son legítimos, ajusta `MAX_FILES` de forma moderada; no aceptes una extracción parcial. |
| Un módulo devuelve 404 durante un despliegue | Espera y repite toda la descarga más tarde. |
| Referencia dañada o JSON inválido | Mueve el archivo dañado a una copia privada y ejecuta una nueva extracción completa. Compara el resultado con la tabla de rutas de este documento. |
| No se encuentra un reemplazo | Deja activa la alternativa de mostrar el contenido de la página e informa al propietario. No desactives la lista permitida. |
| La app responde «Endpoint no permitido» | Comprueba que el método en mayúsculas y la ruta coinciden exactamente con `ALLOWED_ENDPOINTS`. |
| El teléfono sigue usando la ruta anterior | Puede haber un script editado por el usuario o una caché. Sigue [03](03-modo-seguro-y-respaldo-api.md). |
