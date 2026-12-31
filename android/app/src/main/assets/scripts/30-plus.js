// ==UserScript==
// @name         Avisos de Plus
// @summary      Añade una × para cerrar diálogos de Plus, upgrade o premium sin alterar su posición.
// @description  Busca diálogos y modales cuyo texto menciona plus, upgrade, premium o suscripción, y si son pequeños les pone un botón × que los oculta. Respeta position:fixed/absolute. Usa SNF.onTick y el ajuste upsell. Depende de Núcleo.
// @version      1.3.8
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  function apply() {
    if (SNF.settings.get('upsell', true) === false) {
      document.querySelectorAll('.snf-close-plus').forEach(function (b) { b.remove(); });
      return;
    }
    document.querySelectorAll('[role="dialog"],[class*="modal" i],.modal,app-modal').forEach(function (d) {
      if (d.querySelector('.snf-close-plus')) return;
      if (d.closest('#snf-panel,#snf-nearby-sheet,#snf-inbox-sheet,#snf-fav-sheet,#snf-loc-sheet')) return;
      var text = d.textContent || '';
      if (!/plus|upgrade|premium|suscri/i.test(text)) return;
      if (text.length > 900) return;
      var cs = getComputedStyle(d);
      if (cs.position === 'static') d.style.position = 'relative';
      var x = document.createElement('button');
      x.type = 'button';
      x.className = 'snf-close-plus snf-mini';
      x.textContent = '×';
      x.style.cssText = 'position:absolute;top:6px;right:6px;z-index:9;min-height:32px;padding:4px 10px';
      x.onclick = function () { d.classList.add('snf-hide'); };
      d.appendChild(x);
    });
  }
  function mount() {
    if (document.getElementById('snf-plus-toggle') || !document.getElementById('snf-panel')) return;
    var section = SNF.addPanelSection('Plus');
    var t = SNF.addPanelToggle('upsell', 'Ocultar avisos de Plus', true);
    t.id = 'snf-plus-toggle';
    section.appendChild(t);
  }
  SNF.onTick(function () { mount(); apply(); });
})();
