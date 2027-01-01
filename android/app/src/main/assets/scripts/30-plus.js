// ==UserScript==
// @name         Avisos de Plus
// @summary      Añade una × para cerrar diálogos promocionales de Plus sin alterar su posición ni tapar el perfil.
// @description  Busca diálogos promocionales de Plus/upgrade sin botón propio de cierre y añade × que usa el cierre nativo o oculta el app-modal completo (sin dejar fondo oscuro). Nunca toca perfiles ni modales de acceso/verificación. Usa SNF.onTick y el ajuste upsell. Depende de Núcleo.
// @version      1.4.6
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;

  var GATE_RE = /iniciar sesi|registr|sign\s*in|log\s*in|sign\s*up|verif|captcha|edad|age\b|restric|bloque|block|error|foto|photo|¡ups|oops/i;
  var PLUS_RE = /sniffies\s*plus|upgrade\s+to\s+plus|get\s+plus|hazte\s+plus|suscri|premium/i;

  function undo() {
    document.querySelectorAll('.snf-close-plus').forEach(function (b) { b.remove(); });
    document.querySelectorAll('[data-snf-plus-hidden="1"]').forEach(function (el) {
      el.classList.remove('snf-hide');
      delete el.dataset.snfPlusHidden;
    });
  }

  function nativeCloseButton(root) {
    var list = root.querySelectorAll('.close-modal, [aria-label*="close" i], [aria-label*="cerrar" i], [data-testid*="close" i], button .fa-times, button .fa-xmark');
    for (var i = 0; i < list.length; i++) {
      if (!list[i].classList.contains('snf-close-plus')) return list[i];
    }
    return null;
  }

  function apply() {
    if ((SNF.diagnostic && SNF.diagnostic()) || SNF.settings.get('upsell', true) === false) {
      undo();
      return;
    }
    document.querySelectorAll('app-modal, [role="dialog"]').forEach(function (d) {
      var outer = d.closest('app-modal') || d;
      if (outer.querySelector('.snf-close-plus')) return;
      if (outer.closest('#snf-panel,#snf-nearby-sheet,#snf-inbox-sheet,#snf-fav-sheet,#snf-loc-sheet')) return;
      if (outer.querySelector('#app-panel, app-profile-panel, app-profile, #profile-photo')) return;
      if (nativeCloseButton(outer)) return;
      var text = (outer.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text || text.length > 700) return;
      if (GATE_RE.test(text) || !PLUS_RE.test(text)) return;
      var card = outer.querySelector('.infowindow-small, .modal-content, .modal-card') || (outer.tagName !== 'APP-MODAL' ? outer : null);
      if (!card) return;
      var x = document.createElement('button');
      x.type = 'button';
      x.className = 'snf-close-plus snf-mini';
      x.textContent = '×';
      x.setAttribute('aria-label', 'Cerrar');
      x.style.cssText = 'position:absolute;top:6px;right:6px;z-index:9;min-height:32px;padding:4px 10px';
      x.onclick = function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        var nat = nativeCloseButton(outer);
        if (nat) { (nat.closest('button') || nat).click(); return; }
        outer.classList.add('snf-hide');
        outer.dataset.snfPlusHidden = '1';
      };
      card.appendChild(x);
    });
  }

  function mount() {
    if (document.getElementById('snf-plus-toggle') || !document.getElementById('snf-panel')) return;
    var section = SNF.addPanelSection('Plus');
    var t = SNF.addPanelToggle('upsell', 'Ocultar avisos de Plus', true);
    t.id = 'snf-plus-toggle';
    section.appendChild(t);
  }
  SNF.module('plus', { start: function () { mount(); apply(); }, stop: function () { undo(); var t = document.getElementById('snf-plus-toggle'); if (t) t.remove(); } });
  SNF.onTick(function () { mount(); apply(); });
})();
