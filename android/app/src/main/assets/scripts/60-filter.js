// ==UserScript==
// @name         Filtro de texto
// @summary      Busca coincidencias en vivo, oculta chats por texto y resalta los que quieres ver.
// @description  Se actualiza en vivo al escribir en la barra de filtros o en el panel sin recargar. search muestra solo coincidencias (.snf-hide-search); out oculta coincidencias (.snf-hide-out); keep resalta (.snf-ring). Clave: snf.filter.v1. Depende de Núcleo.
// @version      1.3.8
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  var K = 'snf.filter.v1';
  var filter = Object.assign({ search: '', out: '', keep: '' }, SNF.storage.get(K, {}) || {});

  function tokens(text) {
    return String(text || '').toLowerCase().split(',').map(function (w) { return w.trim(); }).filter(function (w) { return w.length > 0; });
  }

  SNF.onStorage(function (key, val) {
    if (key === K) {
      filter = Object.assign({ search: '', out: '', keep: '' }, val || {});
      var outEl = document.getElementById('snf-out');
      var keepEl = document.getElementById('snf-keep');
      if (outEl && document.activeElement !== outEl) outEl.value = filter.out || '';
      if (keepEl && document.activeElement !== keepEl) keepEl.value = filter.keep || '';
    }
  });

  SNF.onRow(function (row) {
    var active = SNF.settings.get('filter', true) !== false;
    var q = String(filter.search || '').trim().toLowerCase();
    var out = active ? tokens(filter.out) : [];
    var keep = active ? tokens(filter.keep) : [];
    var text = (row.textContent || '').toLowerCase();
    var unit = SNF.unitOf(row);

    var hideSearch = !!(q && text.indexOf(q) < 0);
    row.classList.toggle('snf-hide-search', hideSearch);
    if (unit !== row) unit.classList.toggle('snf-hide-search', hideSearch);

    var hideOut = !!(out.length && out.some(function (w) { return text.indexOf(w) > -1; }));
    row.classList.toggle('snf-hide-out', hideOut);
    if (unit !== row) unit.classList.toggle('snf-hide-out', hideOut);

    row.classList.toggle('snf-ring', !!(keep.length && keep.some(function (w) { return text.indexOf(w) > -1; })));
  });

  function mount() {
    if (document.getElementById('snf-out') || !document.getElementById('snf-panel')) return;
    var section = SNF.addPanelSection('Filtro');
    section.appendChild(SNF.addPanelToggle('filter', 'Filtro de texto', true));
    var out = document.createElement('input');
    out.type = 'text'; out.id = 'snf-out'; out.placeholder = 'ocultar si contiene…'; out.value = filter.out;
    var keep = document.createElement('input');
    keep.type = 'text'; keep.id = 'snf-keep'; keep.placeholder = 'resaltar si contiene…'; keep.value = filter.keep;
    var timer = null;
    function bind(input, key) {
      input.addEventListener('input', function () {
        filter[key] = input.value;
        clearTimeout(timer);
        timer = setTimeout(function () { SNF.storage.set(K, filter); SNF.refresh(); }, 180);
      });
    }
    bind(out, 'out'); bind(keep, 'keep');
    section.appendChild(out); section.appendChild(keep);
  }
  SNF.onTick(mount);
})();
