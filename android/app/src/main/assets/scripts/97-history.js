// ==UserScript==
// @name         Historial
// @summary      Recuerda perfiles vistos, con nombre y fotos, en el panel.
// @description  Al abrir un perfil (/profile/:id) guarda id, nombre y fotos visibles en snf.history.v1 solo cuando hay cambios y los lista en el panel. Depende de Núcleo.
// @version      1.3.8
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  var K = 'snf.history.v1';
  var profiles = SNF.storage.get(K, {}) || {};
  var lastSig = '';
  var lastScannedId = '';

  function profileId() {
    var m = location.pathname.match(/^\/profiles?\/([a-zA-Z0-9_-]{6,})/i);
    return m ? m[1] : '';
  }

  function scan() {
    var id = profileId();
    if (!id || id === 'me') return;
    var apiName = (SNF.api && SNF.api.lookupName) ? SNF.api.lookupName(id) : '';
    var nameEl = document.querySelector('[data-testid="cruiserNameLabel"], [data-testid="profileName"], h1');
    var name = apiName || (nameEl && nameEl.textContent ? nameEl.textContent.trim().slice(0, 40) : '');
    var changed = false;
    if (!profiles[id]) {
      profiles[id] = { id: id, name: name, photos: [], last: Date.now() };
      changed = true;
    }
    if (name && profiles[id].name !== name) { profiles[id].name = name; changed = true; }
    if (lastScannedId !== id) {
      lastScannedId = id;
      profiles[id].last = Date.now();
      changed = true;
    }
    document.querySelectorAll('img').forEach(function (img) {
      var src = img.currentSrc || img.src;
      if (!src || src.indexOf('data:') === 0) return;
      if (!img.closest('[class*="photo"], [class*="gallery"], [data-testid*="photo"], [class*="avatar"], #profile-photo, .profile-image-container')) return;
      if (profiles[id].photos.indexOf(src) < 0) {
        profiles[id].photos.push(src);
        changed = true;
      }
    });
    if (profiles[id].photos.length > 20) profiles[id].photos = profiles[id].photos.slice(-20);
    if (changed) SNF.storage.set(K, profiles);
  }

  var section = null;
  function render() {
    if (!section) return;
    var list = section.querySelector('.snf-plist');
    if (!list) return;
    var ids = Object.keys(profiles).sort(function (a, b) { return (profiles[b].last || 0) - (profiles[a].last || 0); }).slice(0, 40);
    var sig = JSON.stringify(ids.map(function (id) { return [id, profiles[id].name || '']; }));
    if (sig === lastSig) return;
    lastSig = sig;
    list.innerHTML = '';
    if (!ids.length) {
      list.innerHTML = '<div class="snf-empty">Sin perfiles vistos todavía.</div>';
      return;
    }
    ids.forEach(function (id) {
      var it = document.createElement('div');
      it.className = 'snf-pitem';
      var nm = document.createElement('span');
      nm.className = 'snf-pname';
      nm.textContent = profiles[id].name || id.slice(0, 8);
      nm.style.cursor = 'pointer';
      nm.onclick = function () { location.href = '/profile/' + encodeURIComponent(id); };
      var del = document.createElement('button');
      del.className = 'snf-mini snf-danger';
      del.textContent = '×';
      del.onclick = function () { delete profiles[id]; SNF.storage.set(K, profiles); lastSig = ''; render(); };
      it.appendChild(nm);
      it.appendChild(del);
      list.appendChild(it);
    });
  }

  function mount() {
    if (section || !document.getElementById('snf-panel')) return;
    section = SNF.addPanelSection('Historial');
    var list = document.createElement('div');
    list.className = 'snf-plist';
    section.appendChild(list);
    render();
  }
  SNF.onTick(function () { scan(); mount(); render(); });
})();
