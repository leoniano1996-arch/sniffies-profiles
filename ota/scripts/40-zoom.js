// ==UserScript==
// @name         Zoom del mapa
// @summary      Desbloquea el zoom del mapa aunque MapLibre venga empaquetado y no sea global.
// @description  Aplica setMaxZoom(24) y setMinZoom(0) al mapa capturado por Núcleo, los mantiene en zoomend/moveend y muestra el estado en el panel. Ajuste: zoom en snf.settings.v1. Depende de Núcleo.
// @version      1.4.6
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;

  function label() {
    var maps = SNF.maps();
    if (SNF.settings.get('zoom', true) === false) return 'zoom: desactivado';
    if (!maps.length) return 'zoom: sin enganchar';
    var st = SNF.mapStrategies();
    var names = Object.keys(st).map(function (k) { return k + '×' + st[k]; }).join(', ');
    var z = '';
    try { z = ' · máx ' + maps[0].getMaxZoom(); } catch (e) {}
    return 'zoom: enganchado (' + maps.length + ' mapa/s; ' + names + ')' + z;
  }

  function paint() {
    var el = document.getElementById('snf-zoomstate');
    if (!el) return;
    var txt = label();
    if (el.textContent !== txt) el.textContent = txt;
    var ok = SNF.maps().length && SNF.settings.get('zoom', true) !== false;
    var cls = 'snf-state ' + (SNF.settings.get('zoom', true) === false ? '' : (ok ? 'snf-ok' : 'snf-warn'));
    if (el.className !== cls) el.className = cls;
  }
  SNF._zoomState = paint;

  function mount() {
    if (document.getElementById('snf-zoomstate') || !document.getElementById('snf-panel')) return;
    var section = SNF.addPanelSection('Mapa');
    section.appendChild(SNF.addPanelToggle('zoom', 'Desbloquear zoom', true));
    var st = document.createElement('div');
    st.id = 'snf-zoomstate';
    st.className = 'snf-state';
    section.appendChild(st);
    var btn = document.createElement('button');
    btn.className = 'snf-mini';
    btn.id = 'snf-zoomretry';
    btn.type = 'button';
    btn.textContent = 'reintentar zoom';
    btn.onclick = function () {
      SNF.retryMaps();
      SNF.applyZoom();
      paint();
      if (!SNF.maps().length) SNF.toast('Aún sin mapa: abre el mapa o recarga');
    };
    section.appendChild(btn);
    paint();
  }

  SNF.onMap(function () { SNF.applyZoom(); paint(); });
  SNF.onTick(function () { mount(); paint(); });
})();
