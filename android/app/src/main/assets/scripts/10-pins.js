// ==UserScript==
// @name         Fijados y notas
// @summary      Estrella en cada chat para fijarlo arriba, añadir una nota y mostrarlo en la pestaña de fijados.
// @description  Añade ☆/★ a cada fila de chat real (chat-list-vertical-item / tr.chatholder-row-item). Al tocar se fija arriba; mantener pulsado oculta el perfil (lista negra). Renderiza los fijados de la app en app-chat-list-pinned usando datos limpios (nombre y avatar de la API) sin cachear HTML de filas. Sustituye el pin de cabecera por ★ dorada. Clave compartida entre sesiones: snf.pins.v1. Depende de Núcleo.
// @version      1.4.6
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF) return;
  var K_PINS = 'snf.pins.v1';
  var pins = SNF.storage.get(K_PINS, {}) || {};
  var lastPanelSig = '';
  var lastTabSig = '';

  function enabled() { return SNF.settings.get('pins', true) !== false; }
  function save() { SNF.storage.set(K_PINS, pins); }
  function orderOf(id) {
    var keys = Object.keys(pins).sort(function (a, b) { return (pins[a].t || 0) - (pins[b].t || 0); });
    var i = keys.indexOf(id);
    return i < 0 ? 0 : i;
  }

  function avatarOf(row) {
    if (!row || !row.querySelector) return '';
    var img = row.querySelector('img[src]');
    if (img && img.getAttribute('src')) return img.getAttribute('src');
    var bg = row.querySelector('.avatar-img,[style*="background"]');
    if (bg) {
      var m = (bg.style.backgroundImage || '').match(/url\(["']?([^"')]+)/);
      if (m) return m[1];
    }
    return '';
  }

  function displayMeta(id, row) {
    var p = SNF.api && SNF.api.lookupPerson ? SNF.api.lookupPerson(id) : null;
    var existing = pins[id] || {};
    var name = (p && p.name) || existing.n || (row ? SNF.nameOf(row) : '') || ('Perfil ' + String(id).slice(-4));
    var avatar = (p && p.avatar) || existing.avatar || (row ? avatarOf(row) : '') || '';
    return { n: name, avatar: avatar };
  }

  function bindLongPress(el, fn) {
    var timer = null;
    el.addEventListener('pointerdown', function (e) {
      e.stopPropagation();
      timer = setTimeout(function () { timer = null; fn(); }, 550);
    });
    el.addEventListener('pointerup', function () { if (timer) { clearTimeout(timer); timer = null; } });
    el.addEventListener('pointercancel', function () { if (timer) { clearTimeout(timer); timer = null; } });
  }

  function toggle(id, row) {
    if (!id) return;
    if (pins[id]) delete pins[id];
    else {
      var meta = displayMeta(id, row);
      pins[id] = { n: meta.n, avatar: meta.avatar, s: SNF.session, t: Date.now() };
    }
    save();
    SNF.refresh();
    render();
    renderPinnedTab();
    SNF.toast(pins[id] ? 'Fijado' : 'Quitado');
  }

  function star(row, id) {
    var b = row.querySelector('.snf-star');
    if (!enabled()) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('button');
      b.type = 'button';
      b.className = 'snf-star';
      b.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        toggle(row.dataset.snfId || id, row);
      }, true);
      bindLongPress(b, function () {
        var black = SNF.storage.get('snf.black.v1', {}) || {};
        var pid = row.dataset.snfId || id;
        if (black[pid]) delete black[pid]; else black[pid] = { n: SNF.nameOf(row), t: Date.now() };
        SNF.storage.set('snf.black.v1', black);
        SNF.toast(black[pid] ? 'Perfil oculto' : 'Perfil visible');
        SNF.refresh();
      });
      var cell = row.matches('tr') ? (row.querySelector('td.conversation-content-container') || row.querySelector('td:last-child')) : null;
      (cell || row).appendChild(b);
    }
    var on = !!pins[id];
    var glyph = on ? '★' : '☆';
    if (b.textContent !== glyph) b.textContent = glyph;
    var pressed = on ? 'true' : 'false';
    if (b.getAttribute('aria-pressed') !== pressed) b.setAttribute('aria-pressed', pressed);
    var tip = on ? 'Quitar de fijados' : 'Fijar arriba (mantén para ocultar)';
    if (b.title !== tip) b.title = tip;
    if (!row.classList.contains('snf-row')) row.classList.add('snf-row');
    row.classList.toggle('snf-pinned', on);
    var ord = on ? String(-100 + orderOf(id)) : '';
    if (row.style.order !== ord) row.style.order = ord;
    var unit = SNF.unitOf(row);
    if (unit !== row) {
      if (unit.dataset.snfUnit !== id) unit.dataset.snfUnit = id;
      unit.classList.toggle('snf-pinned-host', on);
      if (unit.style.order !== ord) unit.style.order = ord;
    }
    if (pins[id] && pins[id].note && row.title !== pins[id].note) row.title = pins[id].note;
  }

  function reorderTable(list, units) {
    units.forEach(function (u) {
      if (!u.__snfAnchor) {
        var a = document.createComment('snf-anchor');
        u.parentElement.insertBefore(a, u);
        u.__snfAnchor = a;
      }
    });
    var pinned = enabled() ? units.filter(function (u) { return pins[u.dataset.snfUnit]; }) : [];
    pinned.sort(function (a, b) { return orderOf(a.dataset.snfUnit) - orderOf(b.dataset.snfUnit); });
    units.forEach(function (u) {
      if (pinned.indexOf(u) >= 0) return;
      var a = u.__snfAnchor;
      if (a && a.parentElement === list && u.previousSibling !== a) list.insertBefore(u, a.nextSibling);
    });
    if (!pinned.length) return;
    var first = units.filter(function (u) { return pinned.indexOf(u) < 0; })[0] || null;
    var cursor = null;
    pinned.forEach(function (u) {
      if (cursor) {
        if (cursor.nextSibling !== u) list.insertBefore(u, cursor.nextSibling);
      } else if (first !== u) {
        list.insertBefore(u, first);
      }
      cursor = u;
    });
  }

  function layout(rows) {
    var lists = [];
    rows.forEach(function (row) {
      var l = SNF.listOf(row);
      if (l && lists.indexOf(l) < 0) lists.push(l);
    });
    lists.forEach(function (list) {
      var tag = list.tagName;
      var isTable = tag === 'TABLE' || tag === 'TBODY' || tag === 'THEAD';
      if (!isTable && !list.classList.contains('snf-list')) list.classList.add('snf-list');
      var units = [].filter.call(list.children, function (c) { return c.dataset && c.dataset.snfUnit; });
      if (!units.length) return;
      if (isTable) reorderTable(list, units);
    });
  }

  function goTo(id) {
    var row = document.querySelector('[data-snf-id="' + id + '"]');
    if (row) {
      row.scrollIntoView({ block: 'center' });
      row.classList.add('snf-flash');
      setTimeout(function () { row.classList.remove('snf-flash'); }, 900);
      row.click();
      return;
    }
    if (SNF.openPanel) SNF.openPanel(false);
    location.assign('/profile/' + encodeURIComponent(id) + '/chat');
  }

  var section = null;
  function render() {
    if (!section) return;
    var list = section.querySelector('.snf-plist');
    if (!list) return;
    var ids = Object.keys(pins).sort(function (a, b) { return (pins[a].t || 0) - (pins[b].t || 0); });
    var sig = JSON.stringify(ids.map(function (id) { return [id, displayMeta(id).n, pins[id].note || '', pins[id].s || '']; }));
    if (sig === lastPanelSig) return;
    lastPanelSig = sig;
    list.innerHTML = '';
    if (!ids.length) {
      list.innerHTML = '<div class="snf-empty">Nada fijado. Toca ☆ en un chat.</div>';
      return;
    }
    ids.forEach(function (id) {
      var meta = displayMeta(id);
      var it = document.createElement('div');
      it.className = 'snf-pitem' + (pins[id].s === SNF.session ? '' : ' snf-other');
      var nm = document.createElement('span');
      nm.className = 'snf-pname';
      nm.textContent = meta.n;
      if (pins[id].note) nm.title = pins[id].note;
      var go = document.createElement('button');
      go.className = 'snf-mini'; go.textContent = 'ir';
      go.onclick = function () { goTo(id); };
      var note = document.createElement('button');
      note.className = 'snf-mini'; note.textContent = 'n'; note.title = 'Nota';
      note.onclick = function () {
        var t = prompt('Nota para este chat:', pins[id].note || '');
        if (t === null) return;
        pins[id].note = t.trim() || undefined;
        save(); render(); SNF.refresh();
      };
      var del = document.createElement('button');
      del.className = 'snf-mini snf-danger'; del.textContent = '×';
      del.onclick = function () { delete pins[id]; save(); render(); renderPinnedTab(); SNF.refresh(); };
      it.appendChild(nm); it.appendChild(go); it.appendChild(note); it.appendChild(del);
      list.appendChild(it);
    });
  }

  function mount() {
    if (section || !document.getElementById('snf-panel')) return;
    section = SNF.addPanelSection('Fijados');
    var list = document.createElement('div');
    list.className = 'snf-plist';
    section.appendChild(list);
    section.appendChild(SNF.addPanelToggle('pins', 'Fijar chats', true));
    render();
  }

  function pinnedHost() {
    var host = document.querySelector('app-chat-list-pinned');
    if (!host) return null;
    return host.querySelector('tbody') || host.querySelector('table') || host;
  }

  function nativeIds(host) {
    var ids = {};
    host.querySelectorAll('chat-list-vertical-item, tr.chatholder-row-item').forEach(function (el) {
      if (el.classList.contains('snf-our-pin')) return;
      var row = el.matches('tr') ? el : (el.querySelector('tr.chatholder-row-item') || el);
      var id = el.id || SNF.idOf(row);
      if (id) ids[id] = el;
    });
    return ids;
  }

  function ensurePinTabStyle() {
    if (document.getElementById('snf-pintab-style')) return;
    var st = document.createElement('style');
    st.id = 'snf-pintab-style';
    st.textContent = '.snf-our-pin{cursor:pointer;background:rgba(15,30,53,.88);border-bottom:1px solid rgba(255,255,255,.08)}' +
      '.snf-our-pin-inner{display:flex;align-items:center;gap:10px;padding:10px 12px;color:#d4d9e4;font:14px Roboto,RedactionSquare,sans-serif}' +
      '.snf-our-pin-av{width:38px;height:38px;border-radius:50%;background:#0a1526 center/cover no-repeat;flex:0 0 38px;border:1px solid rgba(230,201,138,.45)}' +
      '.snf-our-pin-meta{flex:1;min-width:0}' +
      '.snf-our-pin-name{color:#fff;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}' +
      '.snf-our-pin-note{color:#aebcd0;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}';
    (document.head || document.documentElement).appendChild(st);
  }

  function renderPinnedTab() {
    var host = pinnedHost();
    if (!host) {
      lastTabSig = '';
      return;
    }
    ensurePinTabStyle();
    var have = nativeIds(host);
    Object.keys(have).forEach(function (id) {
      if (!pins[id]) return;
      var el = have[id];
      if (!el.querySelector('.snf-pin-mark')) {
        var mark = document.createElement('span');
        mark.className = 'snf-pin-mark';
        mark.textContent = '★';
        mark.style.cssText = 'color:#e6c98a;margin-left:6px;font-size:12px';
        (el.querySelector('.content') || el).appendChild(mark);
      }
    });
    var wanted = Object.keys(pins).filter(function (id) { return !have[id]; });
    var sig = JSON.stringify(wanted.map(function (id) {
      var m = displayMeta(id);
      return [id, m.n, m.avatar, pins[id].note || ''];
    }));
    if (sig === lastTabSig && host.querySelectorAll('.snf-our-pin').length === wanted.length) return;
    lastTabSig = sig;
    host.querySelectorAll('.snf-our-pin').forEach(function (el) { el.remove(); });

    wanted.forEach(function (id) {
      var meta = displayMeta(id);
      var isTable = host.tagName === 'TBODY' || host.tagName === 'TABLE';
      var node = document.createElement(isTable ? 'tr' : 'div');
      node.className = 'snf-our-pin';
      node.dataset.snfPinId = id;
      var container = node;
      if (isTable) {
        var td = document.createElement('td');
        td.colSpan = 4;
        td.style.padding = '0';
        node.appendChild(td);
        container = td;
      }
      var inner = document.createElement('div');
      inner.className = 'snf-our-pin-inner';
      var av = document.createElement('div');
      av.className = 'snf-our-pin-av';
      if (SNF.api && SNF.api.photos) SNF.api.photos.render(av, id, meta.avatar);
      else if (meta.avatar) av.style.backgroundImage = 'url("' + String(meta.avatar).replace(/"/g, '') + '")';
      var info = document.createElement('div');
      info.className = 'snf-our-pin-meta';
      var nm = document.createElement('div');
      nm.className = 'snf-our-pin-name';
      nm.textContent = '★ ' + meta.n;
      info.appendChild(nm);
      if (pins[id].note) {
        var nt = document.createElement('div');
        nt.className = 'snf-our-pin-note';
        nt.textContent = pins[id].note;
        info.appendChild(nt);
      }
      var unpin = document.createElement('button');
      unpin.type = 'button';
      unpin.className = 'snf-mini snf-danger';
      unpin.textContent = '×';
      unpin.title = 'Quitar de fijados';
      unpin.onclick = function (e) {
        e.preventDefault(); e.stopPropagation();
        delete pins[id]; save(); render(); renderPinnedTab(); SNF.refresh();
      };
      inner.appendChild(av);
      inner.appendChild(info);
      inner.appendChild(unpin);
      container.appendChild(inner);
      node.addEventListener('click', function () {
        location.assign('/profile/' + encodeURIComponent(id) + '/chat');
      });
      host.insertBefore(node, host.firstChild);
    });
  }

  function currentChatId() {
    var m = location.pathname.match(/\/profile\/([^/]+)\/chat/);
    return m ? m[1] : '';
  }

  function headerProfileName(id) {
    if (SNF.api && SNF.api.lookupName) {
      var n = SNF.api.lookupName(id);
      if (n) return n;
    }
    var el = document.querySelector('[data-testid="cruiserNameLabel"],[data-testid="profileName"],app-profile-panel h1,app-profile h1');
    var t = el && el.textContent ? el.textContent.trim().slice(0, 40) : '';
    return t || ('Perfil ' + String(id).slice(-4));
  }

  function headerPin() {
    var host = document.querySelector('app-info-window-upper-controls, .info-window-upper-controls');
    if (!host) return;
    var icon = host.querySelector('.fa-thumbtack');
    var btn = icon ? (icon.closest('button, a') || icon.parentElement) : null;
    if (btn && !btn.classList.contains('snf-header-pin') && btn.style.display !== 'none') {
      btn.style.setProperty('display', 'none', 'important');
    }
    var starBtn = host.querySelector('.snf-header-pin');
    if (!starBtn) {
      starBtn = document.createElement('button');
      starBtn.type = 'button';
      starBtn.className = 'snf-header-pin';
      starBtn.style.cssText = 'width:40px;height:40px;border:0;background:transparent;color:#e6c98a;font-size:20px;cursor:pointer';
      starBtn.addEventListener('click', function (e) {
        e.preventDefault(); e.stopPropagation();
        var id = currentChatId();
        if (!id) return;
        if (pins[id]) delete pins[id];
        else pins[id] = { n: headerProfileName(id), avatar: (SNF.api && SNF.api.lookupAvatar(id)) || '', s: SNF.session, t: Date.now() };
        save();
        SNF.refresh();
        render();
        renderPinnedTab();
        headerPin();
      });
      if (btn && btn.parentElement) btn.parentElement.insertBefore(starBtn, btn);
      else host.appendChild(starBtn);
    }
    var id = currentChatId();
    var on = !!(id && pins[id]);
    var glyph = on ? '★' : '☆';
    if (starBtn.textContent !== glyph) starBtn.textContent = glyph;
    var pressed = on ? 'true' : 'false';
    if (starBtn.getAttribute('aria-pressed') !== pressed) starBtn.setAttribute('aria-pressed', pressed);
    var tip = on ? 'Quitar de fijados' : 'Fijar chat';
    if (starBtn.title !== tip) starBtn.title = tip;
  }

  SNF.pins = SNF.pins || {};
  SNF.pins.toggleHeader = function () {
    var id = currentChatId();
    if (!id) {
      var panel = document.querySelector('app-profile-panel, app-profile-panel-chat, [data-user-id]');
      id = panel && (panel.getAttribute('data-user-id') || '');
    }
    if (!id) {
      var m = location.pathname.match(/\/profile\/([^/]+)/);
      id = m ? m[1] : '';
    }
    if (!id) return;
    if (pins[id]) delete pins[id];
    else pins[id] = { n: headerProfileName(id), avatar: (SNF.api && SNF.api.lookupAvatar(id)) || '', s: SNF.session, t: Date.now() };
    save();
    SNF.refresh();
    render();
    renderPinnedTab();
    headerPin();
  };

  SNF.onStorage(function (key, val) {
    if (key === K_PINS) { pins = val || {}; lastPanelSig = ''; lastTabSig = ''; render(); renderPinnedTab(); }
  });
  SNF.onRow(function (row, id) { if (id) star(row, id); });
  SNF.onTick(function (rows) { mount(); layout(rows); render(); renderPinnedTab(); headerPin(); });
  SNF.module('pins', {
    start: function () { SNF.refresh(); },
    stop: function () {
      document.querySelectorAll('.snf-star,.snf-header-pin,.snf-our-pin-row').forEach(function (el) { el.remove(); });
      document.querySelectorAll('.snf-pinned,.snf-pinned-host').forEach(function (el) { el.classList.remove('snf-pinned', 'snf-pinned-host'); });
      var st = document.getElementById('snf-pins-style'); if (st) st.remove();
    }
  });
})();
