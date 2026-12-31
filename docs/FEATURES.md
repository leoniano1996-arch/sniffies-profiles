# Funciones

Todas de cliente. Ninguna requiere token de Plus.

| # | Función | Ajuste |
|---|---|---|
| 1 | Fijar chats con ★ | `pins` |
| 2 | Notas por chat | `pins` |
| 3 | Ocultar publicidad | `ads` |
| 4 | Cerrar avisos de Plus | `upsell` |
| 5 | Desbloquear zoom | `zoom` |
| 6 | Ocultar chateados | `hideChatted` |
| 7 | Filtro de texto | `filter` |
| 8 | Lista negra | `blacklist` |
| 9 | Modo compacto | `compact` |
| 10 | Botón flotante en esquina | `corner` |
| 11 | Copiar, pegar, reset | — |

## Diagnóstico

`snfDiag()` en consola devuelve conteo por selector, filas detectadas, pines, mapas,
esquina, presencia de bridge y versión. El panel muestra si el zoom enganchó y ofrece
reintentar.

## Fuera de alcance

Invisible, quién te vio, viajar y chat ilimitado: backend. El zoom se desbloquea en
cliente pero el radio de carga lo decide el servidor.
