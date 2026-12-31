# Encargo

NO analices el encargo antes de empezar. No devuelvas un plan. No pidas permiso. No
resumas lo que te piden. Primero comandos, luego código, luego build.

## Lectura obligatoria, en este orden

`docs/prompts/00-INDICE.txt` es la puerta. Sin leerlo y sin leer 01–07 no empiezas.
Si algo te parece que no se puede, consulta `docs/prompts/07-ANTI-EXCUSAS.txt` antes de
responder. Está ahí para eso.

## Secuencia exacta

```
bash scripts/preflight.sh
bash scripts/bootstrap.sh
```

`bootstrap` ya crea la rama, aplica el parche, genera el wrapper y compila. Si preflight
está en rojo, corrige el entorno y repite; no sigas.

Después, fase por fase, `docs/PLAN.md`.

Cierre: `bash scripts/verify.sh` en verde y tabla A–F de `docs/ACEPTANCE.md` rellena
con resultados reales.

## Reglas de conducta

1. Sin preguntas antes de la fase 1. Si algo es ambiguo, elige lo más simple que
   compile y anótalo en "decisiones".
2. No reescribas lo que viene en el ZIP. Se aplica tal cual.
3. No borres selectores que no encuentres: ejecuta `snfDiag()` y anota la tabla en
   "pendiente y frágil".
4. Nada de TODOs, nada de "implementa aquí".
5. Máximo 5 iteraciones por fallo. Luego reportas qué falla y qué probaste.
6. Si el contexto se corta, retoma por la fase en la que estabas, sin rehacer.

## Objetivo, en una línea

App Android con perfiles WebView aislados sobre sniffies.com, userscript inyectado en
todos, pines compartidos, botón flotante en esquina y barra de perfiles. Compilando.
