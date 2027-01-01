// ==UserScript==
// @name         Chat unificado
// @summary      Muestra juntas las conversaciones de todas las cuentas, solo en Android y si decides activarlo.
// @description  Abre una vista de solo lectura de la app con las conversaciones de todas las cuentas guardadas. Desactivado de forma predeterminada.
// @version      1.4.0
// ==/UserScript==
(function () {
  'use strict';
  var SNF = window.SNF;
  if (!SNF || window.__SNF_IOS_BUNDLE__ || window.__snfUnifiedLauncher) return;
  window.__snfUnifiedLauncher = true;

  var D = {
    'Chat unificado': 'Unified chat',
    'Muestra juntas las conversaciones de todas las cuentas, solo en Android y si decides activarlo.': 'Shows conversations from all accounts together, on Android only and if you choose to turn it on.',
    'Ver conversaciones': 'View conversations',
    'Desactivado': 'Off',
    'Activado': 'On',
    'Modo seguro activado: solo funciones visuales.': 'Safe mode is on: visual features only.'
  };
  if (SNF.addTranslations) SNF.addTranslations(D);
  function T(s) {
    var en = SNF.lang && SNF.lang() === 'en';
    return en && D[s] ? D[s] : s;
  }
  var seq = 0, pending = {}, state = null, row = null, last = 0;

  function call(op, args) {
    return new Promise(function (resolve) {
      var bridge = window.SnfInbox;
      if (!bridge || typeof bridge.postMessage !== 'function') { resolve({ ok: false }); return; }
      var id = 'launcher-' + (++seq);
      var timer = setTimeout(function () { delete pending[id]; resolve({ ok: false }); }, 180000);
      pending[id] = function (data) { clearTimeout(timer); resolve(data || {}); };
      try {
        var m = Object.assign({ requestId: id, op: op }, args || {});
        bridge.postMessage(JSON.stringify(m));
      } catch (e) {
        clearTimeout(timer);
        delete pending[id];
        resolve({ ok: false });
      }
    });
  }

  function connect() {
    var bridge = window.SnfInbox;
    if (!bridge || bridge.__snfConnected) return;
    bridge.__snfConnected = true;
    bridge.addEventListener('message', function (e) {
      var m;
      try { m = JSON.parse(e.data); } catch (_) { return; }
      var fn = pending[m.requestId];
      if (fn) { delete pending[m.requestId]; fn(m.data); }
    });
  }

  function safe() {
    try { return !!(SNF.api && SNF.api.safeMode && SNF.api.safeMode()); } catch (e) { return false; }
  }

  function draw() {
    var panel = document.getElementById('snf-panel');
    if (!panel || !window.SnfInbox) return;
    connect();
    var accounts = panel.querySelector('#snf-accounts');
    if (!document.getElementById('snf-unified-launcher-style')) {
      var st = document.createElement('style');
      st.id = 'snf-unified-launcher-style';
      st.textContent =
        '#snf-unified-launcher{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin:0 0 10px;padding:7px 9px;border:1px solid rgba(255,255,255,.13);border-radius:11px;background:rgba(7,16,30,.45);min-width:0}' +
        '#snf-unified-launcher .snf-uni-label{display:flex;align-items:center;gap:7px;min-width:0;flex:1;font-size:13px;color:#d4d9e4;cursor:pointer}' +
        '#snf-unified-launcher input{width:18px;height:18px;margin:0;flex:none;accent-color:#e6c98a}' +
        '#snf-unified-launcher button{flex:none;min-height:36px;border:1px solid rgba(230,201,138,.4);border-radius:8px;background:rgba(230,201,138,.08);color:#e6c98a;padding:5px 9px;font-size:12px;cursor:pointer}' +
        '#snf-unified-launcher button:disabled{opacity:.45}' +
        '#snf-unified-launcher .snf-uni-note{width:100%;font-size:12px;color:#ffcc00}';
      (document.head || document.documentElement).appendChild(st);
    }
    if (!row) {
      row = document.createElement('div');
      row.id = 'snf-unified-launcher';
    }
    if (row.parentElement !== panel || (accounts && accounts.nextSibling !== row)) {
      if (accounts) accounts.insertAdjacentElement('afterend', row);
      else {
        var head = panel.querySelector('#snf-panel-head');
        if (head) head.insertAdjacentElement('afterend', row);
        else panel.insertBefore(row, panel.firstChild);
      }
    }
    var on = !!(state && state.enabled);
    var blocked = safe();
    var sig = [T('Chat unificado'), on, blocked].join('|');
    if (row.dataset.sig === sig) return;
    row.dataset.sig = sig;
    row.textContent = '';
    var label = document.createElement('label');
    label.className = 'snf-uni-label';
    var toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.setAttribute('role', 'switch');
    toggle.checked = on;
    toggle.disabled = blocked && !on;
    toggle.onchange = function () {
      var want = toggle.checked;
      toggle.disabled = true;
      call(want ? 'enable' : 'disable').then(function (r) {
        if (r && r.ok) state = r;
        if (row) row.dataset.sig = '';
        draw();
      });
    };
    var text = document.createElement('span');
    text.setAttribute('data-snf-user', '');
    text.textContent = T('Chat unificado');
    label.appendChild(toggle);
    label.appendChild(text);
    row.appendChild(label);
    var open = document.createElement('button');
    open.type = 'button';
    open.setAttribute('data-snf-user', '');
    open.textContent = T('Ver conversaciones');
    open.disabled = blocked;
    open.onclick = function () {
      if (safe()) return;
      if (SNF.openPanel) SNF.openPanel(false);
      call('open');
    };
    row.appendChild(open);
    if (blocked) {
      var note = document.createElement('div');
      note.className = 'snf-uni-note';
      note.setAttribute('data-snf-user', '');
      note.textContent = T('Modo seguro activado: solo funciones visuales.');
      row.appendChild(note);
    }
  }

  function sync() {
    connect();
    return call('accounts').then(function (r) {
      if (r && r.ok) state = r;
      draw();
    });
  }

  SNF.unified = {
    accounts: function () { connect(); return call('accounts'); },
    inbox: function (sessionId) { connect(); return call('inbox', { sessionId: sessionId }); },
    conversation: function (sessionId, conversationId) { connect(); return call('conversation', { sessionId: sessionId, conversationId: conversationId }); },
    open: function () { connect(); return call('open'); }
  };

  var wasOpen = false;
  function tick() {
    var panel = document.getElementById('snf-panel');
    if (!panel || !window.SnfInbox) return;
    draw();
    var open = !panel.classList.contains('snf-hide') && panel.getClientRects().length > 0;
    if (open && (!wasOpen || Date.now() - last > 3000)) {
      last = Date.now();
      sync();
    }
    wasOpen = open;
  }
  if (SNF.onTick) SNF.onTick(tick);
  setInterval(function () {
    var panel = document.getElementById('snf-panel');
    if (panel && !panel.classList.contains('snf-hide')) tick();
    else if (!row) tick();
    else wasOpen = false;
  }, 1000);
})();
