// ==UserScript==
// @name         Favoritos
// @summary      Guarda perfiles con ♥ aunque todavía no hayas chateado con ellos.
// @description  Pone un botón ♥ en filas de chat, en la vista de perfil, en tarjetas y en el popup del mapa. Guarda id, nombre, avatar y fecha en snf.favorites.v1 (compartida entre sesiones). Reemplaza la pestaña Plus de la barra inferior por ♥ Favoritos. Registra la hoja para el botón Atrás. Depende de Núcleo.
// @version      1.4.6
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  var K = 'snf.favorites.v1';
  var favs = SNF.storage.get(K, {}) || {};
  var OID = /^[0-9a-f]{24}$/i;
  var lastPanelSig = '';

  function save() { SNF.storage.set(K, favs); }
  function on() { return SNF.settings.get('favorites', true) !== false; }

  function idFromRoute() {
    var m = location.pathname.match(/\/(?:profile|profiles)\/([0-9a-f]{24})/i);
    return m ? m[1] : '';
  }

  function idFromEl(el) {
    if (!el) return '';
    if (el.id && OID.test(el.id)) return el.id;
    if (el.getAttribute) {
      var attrs = ['data-user-id', 'data-userid', 'data-id'];
      for (var i = 0; i < attrs.length; i++) {
        var v = el.getAttribute(attrs[i]);
        if (v && v.length > 5) return v;
      }
    }
    var nodes = el.querySelectorAll ? el.querySelectorAll('[id],[data-user-id]') : [];
    for (var j = 0; j < nodes.length; j++) {
      if (nodes[j].id && OID.test(nodes[j].id)) return nodes[j].id;
      var d = nodes[j].getAttribute && nodes[j].getAttribute('data-user-id');
      if (d) return d;
    }
    var link = el.querySelector && el.querySelector('a[href*="/profile/"]');
    if (link) {
      var m = (link.getAttribute('href') || '').match(/\/profiles?\/([^/?#]+)/);
      if (m) return m[1];
    }
    var bgs = el.querySelectorAll ? el.querySelectorAll('[style*="background"],img[src]') : [];
    for (var b = 0; b < bgs.length; b++) {
      var src = (bgs[b].style && bgs[b].style.backgroundImage) || bgs[b].getAttribute('src') || '';
      if (String(src).indexOf('default-avatar') > -1) continue;
      var from = SNF.idFromUrl(src);
      if (from) return from;
    }
    return '';
  }

  function avatarOf(el) {
    if (!el || !el.querySelector) return '';
    var img = el.querySelector('img[src]');
    if (img) return img.getAttribute('src') || '';
    var bg = el.querySelector('[style*="background"]');
    if (bg) {
      var m = (bg.style.backgroundImage || '').match(/url\(["']?([^"')]+)/);
      if (m) return m[1];
    }
    return '';
  }

  function nameFrom(el, id) {
    if (id && SNF.api && SNF.api.lookupName) {
      var fromApi = SNF.api.lookupName(id);
      if (fromApi) return fromApi.slice(0, 40);
    }
    if (!el) return id ? ('Perfil ' + String(id).slice(-4)) : 'Perfil';
    var hit = el.querySelector && el.querySelector('[data-testid="cruiserNameLabel"],[data-testid="profileName"],[class*="headline"],[class*="name"],h1,h2,h3');
    var t = (hit && hit.textContent) || '';
    t = t.trim().replace(/\s+/g, ' ');
    return (t || (id ? ('Perfil ' + String(id).slice(-4)) : 'Perfil')).slice(0, 40);
  }

  function toggle(id, meta) {
    if (!id) { SNF.toast('No se pudo leer el perfil'); return; }
    if (favs[id]) delete favs[id];
    else {
      var p = SNF.api && SNF.api.lookupPerson ? SNF.api.lookupPerson(id) : null;
      favs[id] = {
        id: id,
        n: (meta && meta.n) || (p && p.name) || ('Perfil ' + String(id).slice(-4)),
        avatar: (meta && meta.avatar) || (p && p.avatar) || '',
        t: Date.now()
      };
    }
    save();
    paintButtons();
    render();
    SNF.toast(favs[id] ? 'Añadido a favoritos' : 'Quitado de favoritos');
  }

  function button(id, meta, cls) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = cls || 'snf-fav';
    b.dataset.snfFav = id;
    b.addEventListener('click', function (e) {
      e.preventDefault(); e.stopPropagation();
      toggle(b.dataset.snfFav, meta);
    }, true);
    return b;
  }

  function setBtn(b, id) {
    var yes = !!favs[id];
    var glyph = yes ? '♥' : '♡';
    if (b.textContent !== glyph) b.textContent = glyph;
    var pr = yes ? 'true' : 'false';
    if (b.getAttribute('aria-pressed') !== pr) b.setAttribute('aria-pressed', pr);
    var tip = yes ? 'Quitar de favoritos' : 'Guardar en favoritos';
    if (b.title !== tip) b.title = tip;
    if (b.dataset.snfFav !== id) b.dataset.snfFav = id;
  }

  function decorateRow(row, id) {
    if (!id || !on()) {
      var old = row.querySelector('.snf-fav');
      if (old && !on()) old.remove();
      return;
    }
    var b = row.querySelector('.snf-fav');
    if (!b) {
      b = button(id, { n: SNF.nameOf(row), avatar: avatarOf(row) });
      var cell = row.matches('tr') ? (row.querySelector('td.conversation-content-container') || row.querySelector('td:last-child')) : null;
      (cell || row).appendChild(b);
    }
    setBtn(b, id);
    row.classList.toggle('snf-fav-mark', !!favs[id]);
  }

  function scanProfiles() {
    if ((SNF.diagnostic && SNF.diagnostic()) || !on()) {
      document.querySelectorAll('.snf-profile-fav').forEach(function (b) { b.remove(); });
      return;
    }
    // 1.4.6: never set position:relative or append buttons inside app-profile-panel / app-profile / #profile / .profile-panel,
    // because app-profile-panel is position:static with 0px height and its #app-panel child is position:absolute against #app-screen.
    document.querySelectorAll('app-profile > .snf-profile-fav, app-profile-panel > .snf-profile-fav, #profile > .snf-profile-fav, .profile-panel > .snf-profile-fav').forEach(function (b) { b.remove(); });
    var routeId = idFromRoute();
    document.querySelectorAll('app-cruiser-card, [data-testid="cruiserCard"]').forEach(function (card) {
      var id = idFromEl(card);
      if (!id) return;
      var b = card.querySelector('.snf-profile-fav');
      if (!b) {
        b = button(id, { n: nameFrom(card, id), avatar: avatarOf(card) }, 'snf-profile-fav');
        card.appendChild(b);
      }
      setBtn(b, id);
      card.classList.toggle('snf-fav-mark', !!favs[id]);
    });
    document.querySelectorAll('.maplibregl-popup, .maplibregl-popup-content').forEach(function (pop) {
      var id = idFromEl(pop) || routeId;
      if (!id) return;
      var b = pop.querySelector('.snf-profile-fav');
      if (!b) {
        b = button(id, { n: nameFrom(pop, id), avatar: avatarOf(pop) }, 'snf-profile-fav');
        pop.appendChild(b);
      }
      setBtn(b, id);
    });
    document.querySelectorAll('[data-testid="markerUserContainer"], .marker-container.user').forEach(function (m) {
      var id = (m.id && OID.test(m.id)) ? m.id : idFromEl(m);
      if (!id) return;
      var mark = !!favs[id] && on();
      m.classList.toggle('snf-fav-mark', mark);
      var marker = m.closest('.maplibregl-marker') || m;
      marker.classList.toggle('snf-fav-mark', mark);
    });
  }

  function paintButtons() {
    document.querySelectorAll('[data-snf-fav]').forEach(function (b) { setBtn(b, b.dataset.snfFav); });
    scanProfiles();
  }

  SNF.favorites = {
    isFav: function (id) { return !!(id && favs[id]); },
    currentId: function () { return idFromRoute(); },
    toggleHeader: function () {
      var id = idFromRoute();
      if (!id) return false;
      var host = document.querySelector('app-info-window-user, app-profile-panel, app-profile-panel-chat') || document.body;
      toggle(id, { n: nameFrom(host, id), avatar: avatarOf(host) });
      return !!favs[id];
    }
  };

  function openProfile(id) {
    location.href = '/profile/' + encodeURIComponent(id);
  }

  var section = null;
  function render() {
    if (!section) return;
    var list = section.querySelector('.snf-plist');
    if (!list) return;
    var ids = Object.keys(favs).sort(function (a, b) { return (favs[b].t || 0) - (favs[a].t || 0); });
    var sig = JSON.stringify(ids.map(function (id) { return [id, favs[id].n || '']; }));
    if (sig === lastPanelSig) return;
    lastPanelSig = sig;
    list.innerHTML = '';
    if (!ids.length) {
      list.innerHTML = '<div class="snf-empty">Sin favoritos. Toca ♡ en un perfil.</div>';
      return;
    }
    ids.forEach(function (id) {
      var it = document.createElement('div');
      it.className = 'snf-pitem';
      var nm = document.createElement('span');
      nm.className = 'snf-pname';
      nm.textContent = '♥ ' + (favs[id].n || id.slice(0, 6));
      nm.style.cursor = 'pointer';
      nm.onclick = function () { openProfile(id); };
      var go = document.createElement('button');
      go.className = 'snf-mini'; go.textContent = 'abrir';
      go.onclick = function () { openProfile(id); };
      var del = document.createElement('button');
      del.className = 'snf-mini snf-danger'; del.textContent = '×';
      del.onclick = function () { delete favs[id]; save(); render(); paintButtons(); };
      it.appendChild(nm); it.appendChild(go); it.appendChild(del);
      list.appendChild(it);
    });
  }

  function mount() {
    if (section || !document.getElementById('snf-panel')) return;
    section = SNF.addPanelSection('Favoritos');
    var list = document.createElement('div');
    list.className = 'snf-plist';
    section.appendChild(list);
    section.appendChild(SNF.addPanelToggle('favorites', 'Favoritos', true));
    render();
  }

  SNF.onRow(function (row, id) { decorateRow(row, id); });

  var TAB_KEY = 'favReplacePlus';
  function replaceOn() { return SNF.settings.get(TAB_KEY, true) !== false; }

  function plusButtons() {
    return document.querySelectorAll('#lower-nav-zone button[data-testid="plusIcon"], #lower-nav-zone button.plus-nav, app-nav-lower-container button[data-testid="plusIcon"]');
  }

  function restoreTab(btn) {
    if (!btn.dataset.snfFavTab) return;
    if (btn.dataset.snfOrigHtml != null) btn.innerHTML = btn.dataset.snfOrigHtml;
    if (btn.dataset.snfOrigAria != null) btn.setAttribute('aria-label', btn.dataset.snfOrigAria);
    if (btn.dataset.snfOrigDisabled === '1') btn.setAttribute('disabled', '');
    else btn.removeAttribute('disabled');
    delete btn.dataset.snfFavTab;
    btn.classList.remove('snf-fav-tab');
  }

  function paintTab(btn) {
    if (!replaceOn()) { restoreTab(btn); return; }
    if (btn.dataset.snfFavTab === '1' && btn.querySelector('.snf-fav-tab-icon')) {
      if (btn.hasAttribute('disabled')) btn.removeAttribute('disabled');
      return;
    }
    if (btn.dataset.snfOrigHtml == null) btn.dataset.snfOrigHtml = btn.innerHTML;
    if (btn.dataset.snfOrigAria == null) btn.dataset.snfOrigAria = btn.getAttribute('aria-label') || '';
    btn.dataset.snfOrigDisabled = btn.hasAttribute('disabled') ? '1' : '0';
    btn.dataset.snfFavTab = '1';
    btn.classList.add('snf-fav-tab');
    btn.removeAttribute('disabled');
    btn.setAttribute('aria-label', 'Favoritos');
    btn.setAttribute('title', 'Favoritos');
    btn.innerHTML = '<span class="snf-fav-tab-icon" aria-hidden="true">♥</span><span class="snf-fav-tab-label">Favoritos</span>';
  }

  function syncTabs() {
    plusButtons().forEach(paintTab);
    if (!replaceOn()) {
      document.querySelectorAll('button.snf-fav-tab').forEach(restoreTab);
      closeSheet();
    }
  }

  function ensureTabStyle() {
    if (document.getElementById('snf-fav-tab-style')) return;
    var st = document.createElement('style');
    st.id = 'snf-fav-tab-style';
    st.textContent = [
      'button.snf-fav-tab{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;font-family:inherit}',
      'button.snf-fav-tab .snf-fav-tab-icon{font-size:22px;line-height:1;color:#e6c98a}',
      'button.snf-fav-tab .snf-fav-tab-label{font-size:9px;line-height:1.1;letter-spacing:.02em;color:#d4d9e4;font-family:inherit}',
      '#snf-fav-sheet{position:fixed;inset:0;z-index:2147483600;background:rgba(7,16,30,.96);color:#d4d9e4;',
      'font-family:Roboto,RedactionSquare,sans-serif;display:flex;flex-direction:column;',
      'backdrop-filter:blur(18px);-webkit-backdrop-filter:blur(18px)}',
      '#snf-fav-sheet header{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;',
      'border-bottom:1px solid rgba(255,255,255,.12);font-size:15px}',
      '#snf-fav-sheet header strong{font-weight:600;color:#e6c98a}',
      '#snf-fav-sheet .snf-sheet-close{border:1px solid rgba(255,255,255,.14);background:rgba(15,30,53,.8);color:#d4d9e4;',
      'border-radius:8px;width:32px;height:32px;font-size:18px;cursor:pointer}',
      '#snf-fav-sheet .snf-sheet-list{overflow:auto;padding:10px 12px 24px;display:flex;flex-direction:column;gap:8px}',
      '#snf-fav-sheet .snf-sheet-item{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:10px;',
      'background:rgba(15,30,53,.88);border:1px solid rgba(255,255,255,.1)}',
      '#snf-fav-sheet .snf-sheet-av{width:40px;height:40px;border-radius:50%;background:#0f1e35 center/cover no-repeat;flex:0 0 40px;border:1px solid rgba(230,201,138,.45)}',
      '#snf-fav-sheet .snf-sheet-meta{flex:1;min-width:0}',
      '#snf-fav-sheet .snf-sheet-name{color:#fff;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '#snf-fav-sheet .snf-sheet-date{font-size:11px;color:#aebcd0}',
      '#snf-fav-sheet .snf-mini{border:1px solid rgba(255,255,255,.12);border-radius:8px;background:transparent;color:#d4d9e4;font:12px inherit;padding:6px 10px;min-height:34px}',
      '#snf-fav-sheet .snf-danger{color:#e6c98a}'
    ].join('');
    (document.head || document.documentElement).appendChild(st);
  }

  function closeSheet() {
    var sheet = document.getElementById('snf-fav-sheet');
    if (sheet) sheet.remove();
    SNF.unregisterSheet('favorites');
  }

  function fmtDate(t) {
    try { return new Date(t).toLocaleString(SNF.locale ? SNF.locale() : 'es', { day: '2-digit', month: 'short', year: 'numeric' }); }
    catch (e) { return ''; }
  }

  function openSheet() {
    ensureTabStyle();
    closeSheet();
    if (SNF.openPanel) SNF.openPanel(false);
    var sheet = document.createElement('div');
    sheet.id = 'snf-fav-sheet';
    var head = document.createElement('header');
    var title = document.createElement('strong');
    title.textContent = '♥ Favoritos';
    var close = document.createElement('button');
    close.type = 'button';
    close.className = 'snf-sheet-close';
    close.textContent = '×';
    close.onclick = closeSheet;
    head.appendChild(title);
    head.appendChild(close);
    var list = document.createElement('div');
    list.className = 'snf-sheet-list';
    var ids = Object.keys(favs).sort(function (a, b) { return (favs[b].t || 0) - (favs[a].t || 0); });
    if (!ids.length) {
      var empty = document.createElement('div');
      empty.className = 'snf-empty';
      empty.textContent = 'Sin favoritos. Toca ♡ en un perfil.';
      list.appendChild(empty);
    }
    ids.forEach(function (id) {
      var it = document.createElement('div');
      it.className = 'snf-sheet-item';
      var av = document.createElement('div');
      av.className = 'snf-sheet-av';
      if (SNF.api && SNF.api.photos) SNF.api.photos.render(av, id, favs[id].avatar);
      else if (favs[id].avatar) av.style.backgroundImage = 'url("' + String(favs[id].avatar).replace(/"/g, '') + '")';
      var meta = document.createElement('div');
      meta.className = 'snf-sheet-meta';
      var nm = document.createElement('div');
      nm.className = 'snf-sheet-name';
      nm.textContent = favs[id].n || id.slice(0, 6);
      var dt = document.createElement('div');
      dt.className = 'snf-sheet-date';
      dt.textContent = fmtDate(favs[id].t);
      meta.appendChild(nm);
      meta.appendChild(dt);
      var go = document.createElement('button');
      go.type = 'button';
      go.className = 'snf-mini';
      go.textContent = 'Abrir';
      go.onclick = function () { closeSheet(); openProfile(id); };
      var del = document.createElement('button');
      del.type = 'button';
      del.className = 'snf-mini snf-danger';
      del.textContent = '×';
      del.onclick = function () { delete favs[id]; save(); render(); paintButtons(); openSheet(); };
      it.appendChild(av);
      it.appendChild(meta);
      it.appendChild(go);
      it.appendChild(del);
      list.appendChild(it);
    });
    sheet.appendChild(head);
    sheet.appendChild(list);
    document.documentElement.appendChild(sheet);
    SNF.registerSheet('favorites', closeSheet);
  }

  function onPlusEvent(e) {
    if (!replaceOn()) return;
    var btn = e.target && e.target.closest && e.target.closest('button[data-testid="plusIcon"], button.plus-nav, button.snf-fav-tab');
    if (!btn || !btn.closest('#lower-nav-zone, app-nav-lower-container, .bottom-menu')) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    if (e.type === 'click') openSheet();
  }
  document.addEventListener('click', onPlusEvent, true);
  document.addEventListener('pointerup', function (e) {
    if (!replaceOn()) return;
    var hit = document.elementFromPoint(e.clientX, e.clientY);
    var btn = hit && hit.closest && hit.closest('button[data-testid="plusIcon"], button.plus-nav, button.snf-fav-tab');
    if (!btn) {
      var host = hit && hit.closest && hit.closest('.nav-button');
      btn = host && host.querySelector('button[data-testid="plusIcon"], button.snf-fav-tab');
    }
    if (!btn || !btn.closest('#lower-nav-zone, app-nav-lower-container, .bottom-menu')) return;
    if (!btn.disabled && btn.dataset.snfFavTab !== '1') return;
    e.preventDefault();
    e.stopPropagation();
    openSheet();
  }, true);

  function mountReplaceToggle() {
    if (!section || section.querySelector('#snf-fav-replace')) return;
    var t = SNF.addPanelToggle(TAB_KEY, 'Reemplazar Plus por Favoritos', true);
    if (t) {
      t.id = 'snf-fav-replace';
      section.appendChild(t);
      var input = t.querySelector && t.querySelector('input');
      if (input) input.addEventListener('change', function () { syncTabs(); });
    }
  }

  SNF.onStorage(function (key, val) {
    if (key === K) { favs = val || {}; lastPanelSig = ''; render(); paintButtons(); }
  });
  SNF.onTick(function () { mount(); scanProfiles(); render(); ensureTabStyle(); syncTabs(); mountReplaceToggle(); });

  SNF.favorites = {
    toggle: toggle,
    has: function (id) { return !!(id && favs[id]); },
    open: openSheet
  };
  window.__SNF_FAVS__ = function () { return favs; };
  SNF.module('favorites', {
    start: function () { mount(); paintButtons(); },
    stop: function () {
      document.querySelectorAll('.snf-fav,.snf-profile-fav,.snf-fav-tab').forEach(function (el) { el.remove(); });
      document.querySelectorAll('.snf-fav-mark').forEach(function (el) { el.classList.remove('snf-fav-mark'); });
      var sh = document.getElementById('snf-fav-sheet'); if (sh) sh.remove();
      var st = document.getElementById('snf-fav-style'); if (st) st.remove();
    }
  });
})();
