// ==UserScript==
// @name         Copiar, pegar y restaurar
// @summary      Copia o pega los fijados y restaura los ajustes.
// @description  Añade al panel los botones copiar, pegar y restaurar. Copiar pone el JSON de snf.pins.v1 en el portapapeles; pegar lo reemplaza; restaurar borra ajustes y filtros. Depende de Núcleo.
// @version      1.4.6
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  var added = false;
  function mount() {
    if (added || !document.getElementById('snf-actions')) return;
    added = true;
    SNF.addPanelItem('Copiar', function () {
      var pins = SNF.storage.get('snf.pins.v1', {});
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(JSON.stringify(pins));
      SNF.toast('Fijados copiados');
    }, { id: 'copy-pins' });
    SNF.addPanelItem('Pegar', function () {
      var t = prompt('Pega el JSON de fijados:');
      if (!t) return;
      try {
        var pins = JSON.parse(t);
        SNF.storage.set('snf.pins.v1', pins);
        if (window.__SNF_PUSH__) window.__SNF_PUSH__('snf.pins.v1', JSON.stringify(pins));
        SNF.refresh();
      } catch (e) { SNF.toast('JSON inválido'); }
    }, { id: 'paste-pins' });
    SNF.addPanelItem('Restaurar', function () {
      SNF.storage.set('snf.settings.v1', {});
      SNF.storage.set('snf.filter.v1', { search: '', out: '', keep: '' });
      SNF.toast('Ajustes restablecidos. Recarga para verlos.');
      SNF.refresh();
    }, { id: 'reset-settings' });
  }
  SNF.onTick(mount);
})();
