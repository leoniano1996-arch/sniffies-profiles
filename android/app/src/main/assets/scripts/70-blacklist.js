// ==UserScript==
// @name         Lista negra
// @summary      Oculta perfiles marcados manteniendo pulsada la estrella.
// @description  Mantiene snf.black.v1 en memoria (actualizado vía SNF.onStorage) y oculta esas filas con su propia clase (.snf-hide-black). Depende de Núcleo.
// @version      1.4.5
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  var K = 'snf.black.v1';
  var black = SNF.storage.get(K, {}) || {};

  SNF.onStorage(function (key, val) {
    if (key === K) black = val || {};
  });

  SNF.onRow(function (row, id) {
    var hide = !!(SNF.settings.get('blacklist', true) !== false && id && black[id]);
    row.classList.toggle('snf-hide-black', hide);
    var unit = SNF.unitOf(row);
    if (unit !== row) unit.classList.toggle('snf-hide-black', hide);
  });

  function mount() {
    if (document.getElementById('snf-black-toggle') || !document.getElementById('snf-panel')) return;
    var section = SNF.addPanelSection('Lista negra');
    var t = SNF.addPanelToggle('blacklist', 'Lista negra', true);
    t.id = 'snf-black-toggle';
    section.appendChild(t);
  }
  SNF.onTick(mount);
})();
