# Contrato de integración

El repo base es un backend Deno de auth. El proyecto Android vive aparte.

1. `deno.json` conserva tasks y añade `"exclude": ["android"]`.
2. `main.ts` solo por parche: `git apply --recount`.
3. La app no depende del backend. `apiBase` es opcional y por sesión.
4. El script se inyecta por WebView, nunca servido por el backend.

## Origen

`sniffies.com` y `*.sniffies.com`. En localhost también, degradando sin DOM de chat.

## Idempotencia

`document.documentElement.dataset.snfReady`. Kotlin la consulta antes de inyectar.

## Hooks

`fetch`, `WebSocket` y el setter de `maplibregl`, una sola vez, con guarda
`window.__SNF_NET__` y try/catch.

## No se toca

`initializeApp`, `saveConfig`, `loadConfig`, hash, tokens, `imports`.
