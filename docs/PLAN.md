# Plan

| Fase | Entregable | Puerta |
|---|---|---|
| 0 | `bash scripts/preflight.sh` | verde |
| 1 | `bash scripts/bootstrap.sh` | rama, parche, wrapper, debug |
| 2 | `Kv`, `KvDao`, `PinStore`, `AppDb` | `compileDebugKotlin` |
| 3 | `SnfBridge`, `ScriptStore`, `Injector` | build |
| 4 | `SessionWebViewFactory` | build |
| 5 | `MainActivity`, layouts, manifest | build |
| 6 | `assets/userscript.js` | `deno task check:userscript` |
| 7 | A–F | `bash scripts/verify.sh` |

## Orden interno de la fase 4

`getOrCreateProfile`, `new WebView`, `setProfile`, `addJavascriptInterface`, `attach`,
`webChromeClient`, `loadUrl`, `addView`.

## Riesgos

- `MULTI_PROFILE` ausente: TextView con motivo, sin crash.
- El hook de zoom depende de document-start. Con el fallback puede llegar tarde y el
  panel lo indica con "sin enganchar" y botón de reintento.
- Selectores del chat: `snfDiag()` y `docs/SELECTORS.md`.
