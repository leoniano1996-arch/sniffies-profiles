# Tareas automáticas de Sniffies Profiles

Estos manuales permiten que otra persona o asistente continúe el mantenimiento de **Sniffies Profiles**, una app Android no oficial que carga Sniffies y le añade scripts, con un script equivalente para iPhone. El propietario se comunica en español y usa la zona horaria **America/Denver**.

La fuente más reciente debe ser siempre la rama `main` de [leoniano1996-arch/sniffies-profiles](https://github.com/leoniano1996-arch/sniffies-profiles). Las rutas que empiezan por `/workspace/` corresponden a la máquina del mantenedor; en cada manual se indica cómo proceder en otra máquina.

## Índice
| Orden | Manual | Cuándo se ejecuta |
| --- | --- | --- |
| 1 | [01 — Revisión diaria de OpenGriffies](01-revision-diaria-opengriffies.md) | Todos los días, alrededor de las 9:00 AM America/Denver |
| 2 | [02 — Vigilar rutas de la API de Sniffies](02-vigilar-rutas-api-sniffies.md) | En la misma ejecución diaria, después de 01 |
| 3 | [03 — Modo seguro y respaldo de la API](03-modo-seguro-y-respaldo-api.md) | Automáticamente cuando falla la API, cuando el usuario activa el modo seguro y al verificar versiones |
| 4 | [04 — Compilar y publicar](04-compilar-y-publicar.md) | Cuando hay cambios que publicar |

Estado inicial compartido: [opengriffies-last-integrated.txt](opengriffies-last-integrated.txt), último commit de OpenGriffies revisado.

## Reglas comunes
- Conserva todas las funciones que ya funcionan y evita que los controles se superpongan. El panel principal se abre tocando el logotipo de Sniffies.
- Ejecuta las tareas de una en una. No sobrescribas trabajo de otra persona.
- Informa en español cuando haya cambios o fallos que requieran atención. Si no hay novedades, no envíes mensajes.
- No publiques claves, contraseñas, sesiones, datos de usuarios ni código descargado de Sniffies.
- El proyecto usa **GPL-3.0**. Consulta `LICENSE` y `THIRD_PARTY_NOTICES.md`.
- Los términos de Sniffies prohíben herramientas y API no autorizadas. Existe riesgo de suspensión de la cuenta.
- Estos archivos son instrucciones. Para que se ejecuten solos, quien tome el relevo debe programarlos en su propio sistema. Desactiva la programación anterior antes de activar otra, para evitar ejecuciones duplicadas.

## Pendientes (31 de diciembre de 2026)
Pull requests para OpenGriffies preparados, **a la espera de que el propietario los envíe**:
- `fix/atomic-harem-save`: guardado atómico de `harem.json`.
- `feature/links-search-sort`: enlaces de perfiles, búsqueda y ordenación.

Comprueba en https://github.com/mitchellorion/OpenGriffies/pulls si ya fueron enviados antes de preparar otros iguales.
