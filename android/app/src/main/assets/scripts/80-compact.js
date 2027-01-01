// ==UserScript==
// @name         Modo compacto
// @summary      Reduce el alto de las filas de chat.
// @description  Activa la clase snf-compact en <html>, que reduce padding y avatar de las filas. Usa SNF.onTick y el ajuste compact. Depende de Núcleo.
// @version      1.4.6
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  function mount() {
    if (document.getElementById('snf-compact-toggle') || !document.getElementById('snf-panel')) return;
    var section = SNF.addPanelSection('Vista');
    var t = SNF.addPanelToggle('compact', 'Modo compacto', true);
    t.id = 'snf-compact-toggle';
    section.appendChild(t);
  }
  SNF.module('compact', { start: function () { mount(); var on = SNF.settings.get('compact', true) !== false; document.documentElement.classList.toggle('snf-compact', on); }, stop: function () { document.documentElement.classList.remove('snf-compact'); var t = document.getElementById('snf-compact-toggle'); if (t) t.remove(); } });
  SNF.onTick(function () {
    mount();
    var on = SNF.settings.get('compact', true) !== false;
    if (document.documentElement.classList.contains('snf-compact') !== on) {
      document.documentElement.classList.toggle('snf-compact', on);
    }
  });
})();
