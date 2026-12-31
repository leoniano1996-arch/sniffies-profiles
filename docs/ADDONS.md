# Scripts añadidos (API SNF)

El núcleo crea `window.SNF`. Un script añadido en el gestor puede usarla sin tocar el núcleo.

| API | Uso |
| --- | --- |
| `SNF.version` | Versión del núcleo, por ejemplo `1.3.3`. |
| `SNF.onRow(cb)` | `cb(row, id)` por cada fila de chat real en cada pasada. |
| `SNF.onMap(cb)` | `cb(map)` cuando se captura una instancia de MapLibre. |
| `SNF.onTick(cb)` | `cb(rows)` en cada pasada del observador. |
| `SNF.addPanelItem(label, fn)` | Botón en el panel de la esquina. |
| `SNF.addPanelSection(title)` | Devuelve un bloque del panel para meter controles. |
| `SNF.addPanelToggle(key, label, defaultOn)` | Interruptor ligado a `snf.settings.v1`. |
| `SNF.storage.get(key, fallback)` / `SNF.storage.set(key, value)` | Almacenamiento: puente nativo si existe, si no `localStorage`. |
| `SNF.settings.get(key, fallback)` / `SNF.settings.set(key, value)` | Ajustes compartidos. |
| `SNF.maps()` | Mapas capturados. |
| `SNF.retryMaps()` | Vuelve a intentar capturar el mapa. |

Cada script se ejecuta una vez por versión de su código (`window.__snfScripts[id]`). Si guardas una versión nueva, se vuelve a ejecutar en la página abierta. Hazlo idempotente: no dupliques botones.

Los scripts que necesitan enganchar algo antes de que cargue la página deben usar **Guardar y recargar**.

## Ejemplo

```js
// @name         Contador de filas
// @summary      Muestra en el panel cuántas filas de chat hay.
// @description  Usa SNF.onTick y SNF.addPanelSection. No necesita document-start.
// @version      1.0.0
(function () {
  var SNF = window.SNF;
  if (!SNF) return;
  var box;
  SNF.onTick(function (rows) {
    if (!box) {
      if (!document.getElementById('snf-panel')) return;
      var section = SNF.addPanelSection('Contador');
      box = document.createElement('div');
      box.className = 'snf-state';
      section.appendChild(box);
    }
    box.textContent = 'Filas: ' + rows.length;
  });
})();
```
