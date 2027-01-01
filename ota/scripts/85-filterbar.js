// ==UserScript==
// @name         Barra de filtros
// @summary      Muestra los filtros de la app en la lista de chats y en la hoja de filtros de Sniffies.
// @description  Barra compacta arriba de la lista de chats (/chat) con búsqueda en vivo (muestra coincidencias) y chips «Ocultar chateados» y «Lista negra». Sección «Filtros de la app» al inicio de app-upper-nav-layer-panel. Depende de Núcleo.
// @version      1.4.6
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  var FK = 'snf.filter.v1';

  function style() {
    if (document.getElementById('snf-filterbar-style')) return;
    var st = document.createElement('style');
    st.id = 'snf-filterbar-style'; st.setAttribute('data-snf-mod', 'filterbar');
    st.textContent = '#snf-filterbar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:6px 8px;background:rgba(7,16,30,.92);border-bottom:1px solid rgba(255,255,255,.08)}' +
      '#snf-filterbar input{flex:1;min-width:120px;min-height:36px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:#0f1e35;color:#d4d9e4;padding:6px 10px;font:14px Roboto,RedactionSquare,sans-serif}' +
      '.snf-chip{min-height:36px;border-radius:999px;border:1px solid rgba(230,201,138,.45);background:rgba(15,30,53,.9);color:#d4d9e4;padding:6px 10px;font:13px Roboto,RedactionSquare,sans-serif;cursor:pointer}' +
      '.snf-chip[aria-pressed="true"]{background:#e6c98a;color:#07101e;font-weight:600}' +
      '#snf-app-filters{padding:8px 10px 4px;border-bottom:1px solid rgba(255,255,255,.08)}' +
      '#snf-app-filters h4{margin:4px 0 8px;color:#e6c98a;font:600 13px Roboto,RedactionSquare,sans-serif;letter-spacing:.04em;text-transform:uppercase}' +
      '#snf-app-filters label{display:flex;align-items:center;justify-content:space-between;min-height:44px;color:#d4d9e4;font:15px Roboto,RedactionSquare,sans-serif}' +
      '#snf-app-filters input[type=text]{width:100%;box-sizing:border-box;min-height:40px;margin:4px 0 8px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:#07101e;color:#fff;padding:6px 8px}';
    (document.head || document.documentElement).appendChild(st);
  }

  function filterState() {
    return Object.assign({ search: '', out: '', keep: '' }, SNF.storage.get(FK, {}) || {});
  }
  function setField(field, v) {
    var f = filterState();
    f[field] = v;
    SNF.storage.set(FK, f);
    SNF.refresh();
  }

  function chip(label, key, def) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'snf-chip';
    b.dataset.snfKey = key;
    b.textContent = label;
    function sync() {
      var on = def ? (SNF.settings.get(key, true) !== false) : (SNF.settings.get(key, false) === true);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    b.onclick = function () {
      var on = def ? (SNF.settings.get(key, true) !== false) : (SNF.settings.get(key, false) === true);
      SNF.settings.set(key, !on);
      sync();
      SNF.refresh();
    };
    sync();
    return b;
  }

  function listHost() {
    return document.querySelector('app-chat-list-tabs, app-chat-list');
  }

  function mountBar() {
    var host = listHost();
    var existing = document.getElementById('snf-filterbar');
    if (!host) { if (existing) existing.remove(); return; }
    if (existing && host.contains(existing)) return;
    if (existing) existing.remove();
    var bar = document.createElement('div');
    bar.id = 'snf-filterbar';
    var input = document.createElement('input');
    input.type = 'search';
    input.placeholder = 'Buscar chats…';
    input.value = filterState().search || '';
    input.addEventListener('input', function () { setField('search', input.value); });
    bar.appendChild(input);
    bar.appendChild(chip('Ocultar chateados', 'hideChatted', false));
    bar.appendChild(chip('Lista negra', 'blacklist', true));
    host.insertBefore(bar, host.firstChild);
  }

  function row(label, key, def) {
    var lab = document.createElement('label');
    var span = document.createElement('span');
    span.textContent = label;
    var inp = document.createElement('input');
    inp.type = 'checkbox';
    inp.checked = def ? (SNF.settings.get(key, true) !== false) : (SNF.settings.get(key, false) === true);
    inp.onchange = function () { SNF.settings.set(key, inp.checked); SNF.refresh(); };
    lab.appendChild(span);
    lab.appendChild(inp);
    return lab;
  }

  function mountSheet() {
    var panel = document.querySelector('app-upper-nav-layer-panel');
    var existing = document.getElementById('snf-app-filters');
    if (!panel) { if (existing) existing.remove(); return; }
    if (existing && panel.contains(existing)) return;
    if (existing) existing.remove();
    var box = document.createElement('div');
    box.id = 'snf-app-filters';
    var h = document.createElement('h4');
    h.textContent = 'Filtros de la app';
    box.appendChild(h);
    var search = document.createElement('input');
    search.type = 'text';
    search.placeholder = 'Ocultar si contiene…';
    search.value = filterState().out || '';
    search.addEventListener('input', function () { setField('out', search.value); });
    box.appendChild(search);
    box.appendChild(row('Ocultar chateados', 'hideChatted', false));
    box.appendChild(row('Lista negra', 'blacklist', true));
    box.appendChild(row('Filtro de texto', 'filter', true));
    box.appendChild(row('Modo compacto', 'compact', true));
    panel.insertBefore(box, panel.firstChild);
  }

  SNF.onTick(function () { style(); mountBar(); mountSheet(); });
  SNF.module('filterbar', {
    start: function () { SNF.refresh(); },
    stop: function () {
      var fb = document.getElementById('snf-filterbar'); if (fb) fb.remove();
      var af = document.getElementById('snf-app-filters'); if (af) af.remove();
      var st = document.getElementById('snf-filterbar-style'); if (st) st.remove();
    }
  });
})();
